// The built desktop uses the provider CLIs. Development can also load the scripted preview.
const { app, BrowserWindow, Menu, Notification, dialog, ipcMain, shell, screen, nativeTheme, powerMonitor } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
// The branded development launcher still loads the project from the source tree.
const packagedBuild = app.isPackaged && !process.defaultApp;
const distribution = require("../package.json").shiproomDistribution === true;
if (distribution) {
  for (const flag of ["remote-debugging-port", "remote-debugging-pipe", "auto-open-devtools-for-tabs"]) {
    app.commandLine.removeSwitch(flag);
  }
}
if (process.mas) {
  process.env.PATH=path.resolve(process.resourcesPath,"../Helpers")+":/usr/bin:/bin";
  // A Store app cannot read the owner’s global Git identity. Repository-local configuration still takes precedence.
  const cfg=path.join(app.getPath("userData"),"store-gitconfig");
  fs.mkdirSync(path.dirname(cfg),{recursive:true});
  try{fs.writeFileSync(cfg,"[user]\n\tname = Shiproom\n\temail = shiproom@localhost\n",{flag:"wx",mode:0o600});}catch(e){if(e.code!=="EEXIST")throw e;}
  process.env.GIT_CONFIG_GLOBAL=cfg;
}
const { scanFolder, findProjectFile } = require("./scan.cjs");

// Only one engine may append to a workspace or dispatch its unfinished tasks.
if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}
app.on("second-instance", () => {
  const win = BrowserWindow.getAllWindows()[0];
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  } else if (app.isReady()) createWindow();
});

// The app was called Atrium until December 2026, and the desktop app keeps what the owner made (their projects
// and settings) in a folder named after the app. On the first launch under the new name that is copied across,
// before the window opens it. The old folder is left as it was.
function carryOverSavedData() {
  const from = path.join(app.getPath("appData"), "Atrium", "Local Storage");
  const to = path.join(app.getPath("userData"), "Local Storage");
  if (fs.existsSync(to) || !fs.existsSync(from)) return;
  try {
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.cpSync(from, to, { recursive: true });
  } catch (err) {
    reporting.error("settings-migration", err);
    console.error("Shiproom could not carry over the projects saved as Atrium:", err);
  }
}

const DEV_URL = distribution ? undefined : process.env.SHIPROOM_DEV_URL;
// SHIPROOM_DEMO=1 (`pnpm demo`) opens the app with the demo projects, which are always scripted.
const DEMO = process.env.SHIPROOM_DEMO === "1";
const REAL = !DEMO && (!DEV_URL || process.env.SHIPROOM_ENGINE === "real");
const paid = require("../package.json").shiproomPaidTeam === true;
const billing = paid ? require("./billing.cjs").subscription({ version:app.getVersion(), file: path.join(app.getPath("userData"), "subscription.bin"),
  safeStorage: require("electron").safeStorage, clipboard: require("electron").clipboard, shell, live: require("../package.json").shiproomLiveBilling === true }) : null;
const ENGINE = "shiproom:engine";

// The folders the owner picked in the system's dialog since the app opened. A project can be made in these only.
let updates, startupPolicy, lastPolicyCheck=0;
let storePurchase;
let projectBookmarks;
const granted = new Set();
let host = null;
let starting;
function ensureEngine() {
  if (host) return Promise.resolve();
  starting ??= startEngine().catch(error => {
    complain("The engine could not start.", error, "startup");
    throw error;
  }).finally(() => { starting = undefined; });
  return starting;
}
let localConfig = {};
try {
  localConfig = require("node:util").parseEnv(fs.readFileSync(path.resolve(__dirname, "../../../.env"), "utf8"));
} catch (error) { if (error.code !== "ENOENT") console.warn("Could not read analytics configuration."); }
let buildConfig = {};
try { buildConfig = JSON.parse(fs.readFileSync(path.join(__dirname, "../dist/reporting.json"), "utf8")); }
catch (e) { if (e.code !== "ENOENT") console.warn("Invalid built reporting configuration."); }
const reporting = require("./analytics.cjs").analytics({ ...buildConfig, ...localConfig, ...process.env },
  path.join(app.getPath("userData"), "diagnostics"), { version: app.getVersion(), mode: REAL ? "live" : "preview" });
process.on("uncaughtExceptionMonitor", (error, origin) => reporting.error(origin, error));
app.on("child-process-gone", (_e, details) => {
  if (details.reason !== "clean-exit") reporting.error("child-process-" + details.reason);
});
reporting.beginSession();
app.on("will-quit", () => { reporting.reportActivity(); reporting.endSession(); });
reporting.capture("shiproom_started");
carryOverSavedData();
const complain = (what, error, source = "engine") => {
  reporting.error(source, error);
  console.error(`[shiproom] ${what}`, error ?? "");
};
// The workspace goes only to a window showing the app's own page.
const toWindows = (message) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed() && isOwn(w.webContents.getURL())) w.webContents.send(ENGINE, message); };

// Only the app's own page may talk to the engine: not a frame inside it, and not a page that got loaded instead.
// The page is compared whole (the dev server's exact origin, or the built index.html itself), never by prefix:
// http://localhost:5317.example.com starts with the dev server's address and is someone else's page.
const PAGE = path.join(__dirname, "..", "dist", "index.html");
const isOwn = (url) => {
  try {
    const u = new URL(url);
    return DEV_URL ? u.origin === new URL(DEV_URL).origin : u.protocol === "file:" && require("node:url").fileURLToPath(u) === PAGE;
  } catch { return false; }
};
const ownPage = (event) => event.senderFrame === event.sender.mainFrame && isOwn(event.senderFrame.url);
if (process.mas) ipcMain.on("shiproom:codex-home", event => {
  event.returnValue = path.join(app.getPath("userData"), "codex");
});
ipcMain.on("shiproom:engine-kind", (event) => { event.returnValue = REAL ? (paid ? "licensed" : "real") : "scripted"; });
ipcMain.on(ENGINE, (event, message) => {
  if (!REAL || quitting || !ownPage(event)) return;
  if (updates?.state().required && !host) return;
  if (host) host.receive(message);
  else if (message?.kind === "hello") {
    void Promise.resolve(startupPolicy).then(()=>{if (!updates?.state().required) return ensureEngine();}).then(() => host?.receive({ kind: "hello" })).catch(() => {
      if (!event.sender.isDestroyed()) event.sender.send("shiproom:startup-failed");
    });
  }
});

ipcMain.handle("shiproom:feedback", async (event, description, screenshots) => {
  if (!ownPage(event) || typeof description !== "string" || !description.trim() || description.length > 4000 ||
      !Array.isArray(screenshots) || screenshots.length > 3 || screenshots.some(s => typeof s !== "string" || s.length > 2796204))
    throw Error("Invalid feedback.");
  const response = await fetch("https://www.shiproom.si/v1/feedback", { method: "POST", redirect: "error", signal: AbortSignal.timeout(45000),
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ description, screenshots }) });
  if (response.status !== 201) throw Error("Could not submit feedback.");
});
ipcMain.on("shiproom:renderer-error", (event, error) => { if (ownPage(event)) reporting.error("renderer", error); });
ipcMain.on("shiproom:interaction", (event, kind) => {
  if (ownPage(event) && ["button","link","input","select","summary","control"].includes(kind))
    reporting.capture("shiproom_interaction", { control: kind });
});
function handle(channel, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    try { return await handler(event, ...args); }
    catch (error) { if (ownPage(event)) reporting.error(channel, error); throw error; }
  });
}

let sampleWindow;
handle("shiproom:open-sample", async event => {
  if (!process.mas || !ownPage(event)) throw Error("Sample unavailable.");
  if (sampleWindow && !sampleWindow.isDestroyed()) { sampleWindow.focus(); return; }
  // No preload, engine, billing IPC, shared cookies or persistent project state.
  const win = new BrowserWindow({ width: 1180, height: 780, title: "Shiproom sample project",
    parent: BrowserWindow.fromWebContents(event.sender), webPreferences: {
      devTools: !distribution,
      partition: "shiproom-sample-" + require("node:crypto").randomUUID(),
      sandbox: true, contextIsolation: true, nodeIntegration: false
    } });
  sampleWindow = win;
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, respond) => respond(false));
  win.webContents.session.webRequest.onBeforeRequest({ urls: ["http://*/*","https://*/*","ws://*/*","wss://*/*"] }, (_request, respond) => respond({ cancel: true }));
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", e => e.preventDefault());
  win.once("closed", () => { if (sampleWindow === win) sampleWindow = undefined; });
  try { await win.loadFile(PAGE, { query: { demo: "1", view: "plan" } }); }
  catch (error) { if (!win.isDestroyed()) win.close(); throw error; }
});

handle("shiproom:billing", async (event, op, input) => {
  if (!ownPage(event) || !REAL || !billing) throw new Error("Billing is available in the desktop app.");
  if (process.mas) return storePurchase(op,input);
  return billing.action(op, input);
});
const controlDictation = require("./dictation.cjs").dictationController(packagedBuild
  ? path.resolve(process.resourcesPath, "../Helpers/ShiproomDictation")
  : path.join(__dirname, "../dist/ShiproomDictation"));
handle("shiproom:dictate", (event, action, id) => {
  if (!ownPage(event) || process.platform !== "darwin" || !["start", "stop", "cancel"].includes(action))
    throw Error("Dictation is unavailable here.");
  return controlDictation(event.sender, action, id);
});
handle("shiproom:add-provider", async (event, name, command, args) => {
  if (!ownPage(event) || !host) throw new Error("The engine is unavailable.");
  if (typeof name !== "string" || !name.trim() || name.length > 80 || typeof command !== "string" ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,55}$/.test(command) || !Array.isArray(args) || args.length > 12 ||
      args.some(a => typeof a !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(a))) throw new Error("Invalid provider command.");
  if (command !== "agy") {
    const result = await dialog.showMessageBox({ type: "question", message: "Connect this installed provider?",
      detail: [command, ...args].join(" "), buttons: ["Cancel", "Connect"], defaultId: 0, cancelId: 0 });
    if (result.response !== 1) return null;
  }
  return host.addProvider(name.trim(), command, args);
});
handle("shiproom:verify-provider", async event => {
  if (ownPage(event) && host) await host.verifyProvider();
});
handle("shiproom:install-provider", async (event, id, source) => {
  if (!ownPage(event) || !host || !["darwin", "win32", "linux"].includes(process.platform)) throw new Error("Open the desktop app to install a provider.");
  await host.installProvider(id, source, async installer => {
    const answer = await dialog.showMessageBox({ type: "question", message: "Install this custom provider on this computer?",
      detail: "Installer supplied for this provider: " + installer, buttons: ["Cancel", "Install"], defaultId: 0, cancelId: 0 });
    return answer.response === 1;
  });
});
handle("shiproom:provider-login", async (event, id) => {
  if (!ownPage(event) || !host || !["darwin", "win32", "linux"].includes(process.platform)) throw new Error("Open the desktop app to sign in.");
  if (process.mas) {
    if (id !== "codex") throw Error("Provider unavailable in this edition.");
    return require("./store-provider-login.cjs").login({binary:path.resolve(process.resourcesPath,"../Helpers/codex"), home:path.join(app.getPath("userData"),"codex"), open:url=>shell.openExternal(url), recheck:()=>host?.recheck()});
  }
  const commands = new Map([["claude", "claude auth login"], ["codex", "codex login"], ["gemini", "agy acp --login"]]);
  const command = commands.get(id);
  if (!command) throw new Error("Use this provider’s own sign-in instructions.");
  if (process.platform === "linux") {
    const [exe,...args] = command.split(" ");
    await new Promise((resolve,reject) => {
      const child = require("node:child_process").spawn("x-terminal-emulator", ["-e",exe,...args], {
        detached:true, stdio:"ignore", env:{...process.env, PATH:[path.join(app.getPath("home"),".local","bin"),process.env.PATH].join(":")}
      });
      child.once("error",()=>reject(new Error("Open a terminal and run " + command + " to sign in.")));
      child.once("spawn",()=>{child.unref();resolve();});
    });
    return;
  }
  if (process.platform === "win32") {
    const system = process.env.SystemRoot || "C:\\Windows";
    const terminal = path.join(system, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const script = '$env:Path = "$HOME\\.local\\bin;$env:LOCALAPPDATA\\agy\\bin;$env:LOCALAPPDATA\\Programs\\OpenAI\\Codex\\bin;$env:Path"; ' + command;
    const child = require("node:child_process").spawn(terminal,
      ["-NoProfile", "-NoExit", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")],
      { cwd: app.getPath("home"), detached: true, stdio: "ignore", windowsHide: false });
    await new Promise((resolve, reject) => { child.once("error", reject); child.once("spawn", resolve); });
    child.unref();
    return;
  }
  await require("node:util").promisify(require("node:child_process").execFile)("/usr/bin/osascript",
    ["-e", 'tell application "Terminal" to do script "PATH=\\"$HOME/.local/bin:$PATH\\" ' + command + '"', "-e", 'tell application "Terminal" to activate']);
});

let notificationTarget;
ipcMain.handle("shiproom:notification-target", event => {
  if (!ownPage(event)) return null;
  const target = notificationTarget;
  notificationTarget = undefined;
  return target ?? null;
});
const alerts = new Map([
  ["decision-raised", ["A project decision needs your answer.", "decisions"]],
  ["permission-asked", ["An agent is waiting for permission.", "briefing"]],
  ["task-blocked", ["A task needs your attention.", "plan"]],
]);
function saved(fact, project) {
  reporting.saved(fact);
  const alert = alerts.get(fact.type);
  if (!project || !alert || BrowserWindow.getFocusedWindow() || !Notification.isSupported()) return;
  const n = new Notification({ title: "Shiproom", body: alert[0] });
  n.on("click", () => {
    notificationTarget = { project, view: alert[1], decision: fact.type === "decision-raised" ? fact.id : undefined };
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return createWindow();
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    if (isOwn(win.webContents.getURL())) win.webContents.send("shiproom:notification");
  });
  n.on("failed", () => reporting.error("mac-notification"));
  n.show();
}

async function startEngine() {
  const { startHost } = require("./host.cjs");
  host = await startHost({
    folder: path.join(app.getPath("userData"), "engine"),
    worktrees: path.join(app.getPath("userData"), "worktrees"),
    async chooseRepository(folder) {
      const base = await fs.promises.realpath(folder);
      const entries = await fs.promises.readdir(base, { withFileTypes: true });
      const names = entries.filter(entry => entry.isDirectory() && fs.existsSync(path.join(base, entry.name, ".git")))
        .map(entry => entry.name).sort();
      const choices = names.length <= 3 ? names : [];
      const browse = choices.length;
      const { response } = await dialog.showMessageBox({
        type: "question",
        message: "Which repository should the team work in?",
        detail: choices.length
          ? `The open folder, ${path.basename(base)}, contains separate Git repositories. Choose the repository to use.`
          : `The open folder, ${path.basename(base)}, has no Git repository at its root. Select a Git repository inside it.`,
        buttons: [...choices, "Browse…", "Cancel"],
        cancelId: browse + 1,
        defaultId: browse + 1,
        noLink: true,
      });
      if (response === browse + 1) return null;
      let selected;
      if (response < browse) selected = path.join(base, choices[response]);
      else {
        const picked = await dialog.showOpenDialog({
          title: "Choose a Git repository",
          buttonLabel: "Use this repository",
          defaultPath: folder,
          properties: ["openDirectory"],
        });
        if (picked.canceled || !picked.filePaths.length) return null;
        selected = picked.filePaths[0];
      }
      const repo = await fs.promises.realpath(selected);
      const relative = path.relative(base, repo);
      if (!relative || relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative) ||
          !fs.existsSync(path.join(repo, ".git"))) throw new Error("Choose a Git repository folder inside the open project.");
      return repo;
    },
    env: process.mas ? { ...process.env, CODEX_HOME: path.join(app.getPath("userData"), "codex") } : process.env,
    bundledProviderDir: process.mas ? path.resolve(process.resourcesPath, "../Helpers") : undefined,
    teamAllowed: paid ? async () => {
      if (quitting || updates?.state().required) return false;
      const allowed = await billing.teamAllowed();
      if (!allowed) for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed() && isOwn(win.webContents.getURL())) win.webContents.send("shiproom:upgrade-required");
      }
      return allowed;
    } : undefined,
    granted: (folder) => granted.has(folder),
    post: toWindows,
    onError: complain,
    saved,
    action: command => reporting.capture(command.type === "look" ? "shiproom_screen" : "shiproom_command",
      command.type === "look" ? { screen: command.view } : { action: command.type }),
  });
}

const icon = path.join(__dirname, "..", process.env.SHIPROOM_DEV_URL ? "public" : "dist", "shiproom.png");
let workspaceWindow;
function createWindow() {
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  // Fit a 16:9 workspace inside the usable desktop, leaving room around the window.
  const width = Math.floor(Math.min(1280, workArea.width * 0.9, workArea.height * 0.9 * 16 / 9));
  const height = Math.round(width * 9 / 16);
  const win = new BrowserWindow({
    icon,
    x: workArea.x + Math.floor((workArea.width - width) / 2),
    y: workArea.y + Math.floor((workArea.height - height) / 2),
    width,
    height,
    minWidth: Math.min(1120, width),
    minHeight: Math.min(720, height),
    title: "Shiproom",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition: { x: 18, y: 18 },
    vibrancy: "sidebar",
    visualEffectState: "followWindow",
    backgroundColor: "#00000000",
    show: false,
    webPreferences: {
      devTools: !distribution,
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  workspaceWindow = win;
  win.once("closed", () => { if (workspaceWindow === win) workspaceWindow = undefined; });
  let lastRecovery = 0;
  let recoveryPrompt = false;
  const offerReload = async () => {
    if (recoveryPrompt || quitting || win.isDestroyed()) return;
    recoveryPrompt = true;
    try {
      const { response } = await dialog.showMessageBox(win, {
        type: "warning", message: "The Shiproom window stopped responding.",
        detail: "Reload the window to reconnect to your workspace. Unsent text may be lost.",
        buttons: ["Keep waiting", "Reload window"], cancelId: 0, defaultId: 0,
      });
      if (response === 1 && !win.isDestroyed() && !quitting) win.webContents.reload();
    } finally { recoveryPrompt = false; }
  };
  win.on("unresponsive", () => { void offerReload().catch(error => complain("Window recovery failed.", error)); });
  win.webContents.on("render-process-gone", (_event, details) => {
    if (quitting || details.reason === "clean-exit" || win.isDestroyed()) return;
    reporting.error("renderer-" + details.reason);
    if (Date.now() - lastRecovery < 60000) {
      void offerReload().catch(error => complain("Window recovery failed.", error));
      return;
    }
    lastRecovery = Date.now();
    win.webContents.reload();
  });
  win.webContents.on("did-fail-load", (_event, code, _description, _url, mainFrame) => {
    if (mainFrame && code !== -3) reporting.error("window-load-" + code);
  });
  win.once("ready-to-show", () => win.show());

  // Two-finger swipe (macOS) and mouse back/forward (Windows) move through the app's own history.
  const go = (d) => win.webContents.executeJavaScript(d < 0 ? "history.back()" : "history.forward()").catch(() => {});
  win.on("swipe", (_e, dir) => { if (dir === "left") go(1); if (dir === "right") go(-1); });
  win.on("app-command", (_e, cmd) => { if (cmd === "browser-backward") go(-1); if (cmd === "browser-forward") go(1); });

  // Coming back to the window is when the owner may have installed a tool, signed in, or switched accounts in
  // a terminal: the engine looks again, so the window says how things are now without being asked.
  win.on("focus", () => { if (host) host.recheck(); });

  // Never navigate the app window away from the app; open external links in the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (isOwn(url) && (DEV_URL || url === win.webContents.getURL())) return;
    event.preventDefault();
  });

  // With the demo projects when asked for; without, the app starts with what the owner made.
  if (DEV_URL) win.loadURL(DEMO ? `${DEV_URL}/?demo` : DEV_URL);
  else win.loadFile(PAGE, DEMO ? { search: "demo" } : undefined);
  return win;
}

function requestOpenFolder() {
  const win = workspaceWindow ?? createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  const contents = win.webContents;
  const request = () => {
    if (!contents.isDestroyed() && isOwn(contents.getURL())) contents.send("shiproom:request-open-folder");
  };
  if (!contents.getURL() || contents.isLoadingMainFrame()) contents.once("did-finish-load", request);
  else request();
}

// The owner picks a folder in the system's own dialog and Shiproom reads what is in it. The renderer never
// passes a path: it can only ask for the dialog, so it cannot make the main process read anywhere else.
handle("shiproom:open-folder", async (event, mode) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || event.senderFrame !== event.sender.mainFrame) return { ok: false, reason: "refused" };
  const fresh = mode === "new";
  const picked = await dialog.showOpenDialog(win, {
    securityScopedBookmarks: !!process.mas,
    title: fresh ? "Start an empty project" : "Open Folder",
    buttonLabel: fresh ? "Use this folder" : "Open",
    properties: ["openDirectory", "createDirectory"],
  });
  if (picked.canceled || !picked.filePaths[0]) return { ok: false, reason: "cancelled" };
  try {
    if(process.mas) projectBookmarks.add(picked.filePaths[0],picked.bookmarks?.[0]);
    const folder = await scanFolder(picked.filePaths[0]);
    granted.add(folder.path);
    return { ok: true, folder };
  } catch (err) {
    reporting.error("folder-scan", err);
    return { ok: false, reason: err && err.code === "EACCES" || err && err.code === "EPERM" ? "no-access" : "unreadable", path: picked.filePaths[0] };
  }
});

handle("shiproom:specifications", async (event, action, project, ...args) => {
  if (!ownPage(event) || !host) throw Error("The project is unavailable.");
  if (action === "template") return host.specificationTemplate(project, args[0]);
  if (action === "list") return host.specifications(project);
  if (action === "read") return host.documents(project, args[0]);
  if (action === "save") return host.saveDocument(project, ...args);
  throw Error("Unknown specification action.");
});

// The user selects the specification. Return only a path inside the current project.
handle("shiproom:pick-specification", async (event, project) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || !ownPage(event) || typeof project !== "string") return null;
  const root = await fs.promises.realpath(host.projectFolder(project));
  const selected = await dialog.showOpenDialog(win, {
    title: "Choose a feature spec", defaultPath: root, properties: ["openFile"],
    filters: [{ name: "Markdown specifications", extensions: ["md"] }],
  });
  if (selected.canceled || !selected.filePaths[0]) return null;
  const file = await fs.promises.realpath(selected.filePaths[0]);
  const relative = path.relative(root, file);
  if (!relative || relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative) || path.extname(file).toLowerCase() !== ".md") {
    throw new Error("Choose a Markdown file inside this project.");
  }
  return relative.split(path.sep).join("/");
});

// The owner clicked a file, folder or web page an agent named in the conversation: the system opens it in the
// owner's own app for it, as a double-click in Finder would. What would run as a program when opened (an app,
// a script, an installer, a launcher) is shown in Finder instead, never opened, whoever named it. A path in
// the project is read from the project's folder.
const RUNS = /\.(app|appex|command|tool|sh|bash|zsh|csh|ksh|fish|py|pyw|pl|rb|php|js|mjs|cjs|scpt|scptd|applescript|workflow|action|terminal|shortcut|pkg|mpkg|dmg|iso|exe|bat|cmd|com|ps1|vbs|msi|jar|webloc|inetloc|fileloc|url|desktop|lnk|prefpane|kext|bundle|plugin|osax|saver|qlgenerator|mdimporter|mobileconfig)$/i;
const expandHome = (p) => (p === "~" || p.startsWith("~/") ? path.join(require("node:os").homedir(), p.slice(1)) : p);
// A Finder alias is a file of bookmark data that opens what it points to, wherever that is: it is judged as a
// program, since what it leads to is not known until it is opened.
async function isAlias(file) {
  const handle = await fs.promises.open(file, "r").catch(() => null);
  if (!handle) return false;
  try {
    const head = Buffer.alloc(16);
    const { bytesRead } = await handle.read(head, 0, 16, 0);
    return bytesRead >= 12 && head.toString("latin1", 0, 4) === "book" && head.toString("latin1", 8, 12) === "mark";
  } finally { await handle.close(); }
}
handle("shiproom:open", async (event, asked) => {
  if (!ownPage(event)) return "refused";
  const target = typeof asked?.target === "string" ? asked.target.trim() : "";
  if (!target || target.length > 4096 || target.includes("\0")) return "refused";
  if (/^https?:\/\//i.test(target)) {
    try { new URL(target); } catch { return "refused"; }
    await shell.openExternal(target);
    return "opened";
  }
  const base = typeof asked?.base === "string" ? expandHome(asked.base.trim()) : "";
  const named = expandHome(target);
  const full = path.isAbsolute(named) ? path.normalize(named) : path.isAbsolute(base) ? path.resolve(base, named) : null;
  if (!full || (process.platform === "win32" && !/^[a-z]:[\\/]/i.test(full))) return "refused";
  // "src/app.ts:12" names a line in a file: the file is what opens.
  const candidates = new Set([full, full.replace(/:\d+(?::\d+|[–-]\d+)?$/, "")]);
  let file, real;
  for (const candidate of candidates) {
    if (process.platform === "win32" && candidate.slice(2).includes(":")) continue;
    real = await fs.promises.realpath(candidate).catch(() => null);
    if (real) { file = candidate; break; }
  }
  if (!real && !path.isAbsolute(named) && path.extname(named)) {
    const match = await findProjectFile(base, named);
    file = match.file;
    if (match.ambiguous) {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) return "ambiguous";
      file = await new Promise(resolve => {
        const menu = Menu.buildFromTemplate(match.files.map(candidate => ({
          label: path.relative(base, candidate), click: () => resolve(candidate),
        })));
        menu.popup({ window: win, callback: () => setImmediate(() => resolve(null)) });
      });
      if (!file) return "ambiguous";
    }
    if (file) real = await fs.promises.realpath(file).catch(() => null);
  }
  if (!real) return "missing";
  const info = await fs.promises.stat(real).catch(() => null);
  if (!info) return "missing";
  // Judged by what it really is: a link named like a document may lead to a program.
  const revealOnWindows = process.platform === "win32" && info.isFile() && !/\.(txt|md|csv|json|pdf|png|jpe?g|gif|webp)$/i.test(real);
  const program = revealOnWindows || RUNS.test(file) || RUNS.test(real) || (info.isFile() && (((info.mode & 0o111) !== 0 && !path.extname(real)) || await isAlias(real)));
  if (program || (await shell.openPath(real))) shell.showItemInFolder(real); // nothing on this Mac opens it: shown where it is
  return "opened";
});

app.whenReady().then(() => {
  if(process.mas) storePurchase=require("./store-purchases.cjs").storePurchases(require("electron").inAppPurchase,billing,url=>shell.openExternal(url));
  if(process.mas){ projectBookmarks=require("./store-bookmarks.cjs").bookmarks(app,path.join(app.getPath("userData"),"project-bookmarks.json"));app.on("will-quit",()=>projectBookmarks.close()); }
  if (REAL && packagedBuild) {
    const sample=()=>reporting.sampleActivity(Boolean(BrowserWindow.getFocusedWindow()) && powerMonitor.getSystemIdleTime()<60);
    const checkIn=()=>{reporting.reportActivity();void billing?.reportOpen(reporting.activity()).then(country=>{if(country!==undefined)reporting.setRegion(country);});};
    sample();
    setInterval(sample,15000).unref();
    powerMonitor.on("suspend",()=>reporting.sampleActivity(false));
    app.on("browser-window-blur",()=>reporting.sampleActivity(false));
    checkIn();
    setInterval(checkIn,5*60*1000).unref();
  }
  const appearanceFile = path.join(app.getPath("userData"), "appearance");
  const modes = { system: "Use System Setting", light: "Light", dark: "Dark" };
  if (fs.existsSync(appearanceFile)) {
    try {
      const savedMode = fs.readFileSync(appearanceFile, "utf8").trim();
      if (Object.hasOwn(modes, savedMode)) nativeTheme.themeSource = savedMode;
    } catch (error) { complain("Could not load appearance.", error, "appearance"); }
  }
  function setMode(mode) {
    if (!Object.hasOwn(modes, mode)) throw new Error("Unknown appearance.");
    fs.writeFileSync(appearanceFile, mode);
    nativeTheme.themeSource = mode;
    const item = Menu.getApplicationMenu()?.getMenuItemById("theme-" + mode);
    if (item) item.checked = true;
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send("shiproom:appearance-changed", mode);
    return mode;
  }
  ipcMain.handle("shiproom:appearance", (event, mode) => {
    if (!ownPage(event)) throw new Error("Unavailable outside Shiproom.");
    return mode === undefined ? nativeTheme.themeSource : setMode(mode);
  });
  const appearance = Object.entries(modes).map(([mode, label]) => ({
    id: "theme-" + mode, label, type: "radio", checked: nativeTheme.themeSource === mode,
    click() {
      try { setMode(mode); }
      catch (error) { complain("Could not save appearance.", error, "appearance"); }
    },
  }));
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
    { role: "fileMenu", submenu: [
      { id: "open-folder", label: "Open Folder…", accelerator: "CmdOrCtrl+O", click: requestOpenFolder },
      { type: "separator" }, { role: process.platform === "darwin" ? "close" : "quit" },
    ] },
    { role: "editMenu" },
    { label: "View", submenu: [
      { role: "reload" }, { type: "separator" }, { role: "resetZoom" },
      { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" },
    ] },
    { role: "windowMenu" }, { label: "Appearance", submenu: appearance },
  ]));
  app.dock?.setIcon(icon);
  if (!process.mas && packagedBuild && require("../package.json").shiproomLiveBilling && ["darwin","win32"].includes(process.platform)) {
    updates=require("./update-driver.cjs")({app,notify:state=>{
      for(const w of BrowserWindow.getAllWindows()) if(!w.isDestroyed() && isOwn(w.webContents.getURL())) w.webContents.send("shiproom:update-state",state);
    },async prepare(){
      if(starting) await starting;
      if(host?.activeWork()){
        const answer=await dialog.showMessageBox({type:"question",message:"Stop active work and restart Shiproom?",
          detail:"Your team is running. You can wait for it to finish or stop it now to install the update.",buttons:["Keep working","Stop and restart"],defaultId:0,cancelId:0});
        if(answer.response!==1) return false;
      }
      quitting=true;
      try {if (host) {await host.stop();host=null;}} catch(e){quitting=false;throw e;}
      return true;
    }});
    function refresh(){lastPolicyCheck=Date.now();return updates.check();}
    startupPolicy=refresh();
    setInterval(refresh,30*60*1000).unref();
    app.on("browser-window-focus",()=>{if(Date.now()-lastPolicyCheck>60000) void refresh();});
  }
  handle("shiproom:update",async(event,op)=>{
    if(!ownPage(event) || !updates) return null;
    await startupPolicy;
    if(op==="read") return updates.state();
    if(op==="check") return updates.check();
    if(op==="download") return updates.download();
    if(op==="install") return updates.install();
    if(op==="website") {await shell.openExternal("https://www.shiproom.si/");return updates.state();}
    throw Error("Unknown update action");
  });
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
  if (REAL) void Promise.resolve(startupPolicy).then(()=>{if(!updates?.state().required) return ensureEngine();}).catch(() => { /* The window receives the failure on its handshake. */ });
});

// Quitting waits for the engine: the tools it started are closed and what was said is written down first.
let quitting = false;
app.on("before-quit", (event) => {
  if (!host || quitting) return;
  quitting = true;
  event.preventDefault();
  const closing = host;
  host = null;
  closing.stop().catch((error) => complain("The engine did not stop cleanly.", error)).finally(() => app.quit());
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
