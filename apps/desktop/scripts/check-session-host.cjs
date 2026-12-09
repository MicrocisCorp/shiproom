// Run after building the desktop. Uses temporary logs and checkouts throughout.
const { app, BrowserWindow, ipcMain } = require("electron");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { startHost } = require("../electron/host.cjs");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "shiproom-sessions-"));
const repo = path.join(temp, "repo");
const preload = path.join(temp, "preload.cjs");
app.setPath("userData", path.join(temp, "profile"));
fs.writeFileSync(preload, `
  const { contextBridge, ipcRenderer } = require("electron");
  contextBridge.exposeInMainWorld("shiproom", { engine: {
    post: message => ipcRenderer.send("to-host", message),
    listen(fn) {
      const listener = (_, message) => fn(message);
      ipcRenderer.on("to-window", listener);
      return () => ipcRenderer.removeListener("to-window", listener);
    }
  }});
`);

async function check() {
  fs.mkdirSync(repo);
  const git = (...args) => execFileSync("git", ["-C", repo, ...args], { stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.com", "-c", "core.hooksPath=/dev/null", "commit", "--allow-empty", "-qm", "Base");

  const win = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { preload } });
  let host, workspace;
  const errors = [];
  const start = () => startHost({
    folder: path.join(temp, "logs"), worktrees: path.join(temp, "trees"),
    env: { HOME: temp, PATH: "" }, granted: folder => folder === repo,
    onError: (message, error) => errors.push([message, String(error)]),
    post: message => {
      if (message.kind === "workspace") workspace = message.workspace;
      win.webContents.send("to-window", message);
    },
  });
  const js = source => win.webContents.executeJavaScript(source);
  async function until(source) {
    for (let i = 0; i < 150; i++) {
      if (await js("Boolean(" + source + ")")) return;
      await delay(30);
    }
    throw Error("Timed out waiting for " + source);
  }
  const load = () => win.loadFile(path.join(__dirname, "../dist/index.html"));
  try {
    host = await start();
    ipcMain.on("to-host", (_, message) => host.receive(message));
    host.receive({ kind: "command", command: {
      type: "create-mission", id: "original", name: "Session fixture", repo, folder: repo, fresh: false, team: [],
    } });
    await load();
    const add = 'document.querySelector("[aria-label=\'New session in Session fixture\']")';
    await until(add);
    await js(add + ".click()");
    const selected = 'document.querySelector("#projects [aria-current=page]")';
    await until(selected + '?.innerText.includes("New session")');
    const session = workspace.missions.find(m => m.sessionParent === "original");
    assert.ok(session.checkout && fs.existsSync(host.projectFolder(session.meta.id)));
    const expectTeam = process.env.SHIPROOM_EXPECT_TEAM === "1";
    assert.equal(workspace.runsTeam, expectTeam, "The host must match the edition under test");
    const tabs = '.tabs [role=tab]';
    const names = await js('Array.from(document.querySelectorAll(' + JSON.stringify(tabs) + '), b => b.childNodes[0].textContent.trim())');
    assert.deepEqual(names, expectTeam ? ["Briefing", "Team", "Changes", "Plan and Specs", "Decisions", "Catches"] : ["Briefing", "Team"]);
    for (let i = 0; i < names.length; i++) {
      const tab = 'document.querySelectorAll(' + JSON.stringify(tabs) + ')[' + i + ']';
      await js(tab + ".click()");
      await until(tab + '.getAttribute("aria-selected") === "true" && document.querySelector(".content").childElementCount > 0');
    }
    await host.stop();
    host = await start();
    await load();
    await until(selected + '?.innerText.includes("New session")');
    assert.equal(workspace.open, session.meta.id);
    assert.equal(host.projectFolder("original"), repo);
    assert.equal(workspace.missions.length, 2);
    assert.deepEqual(errors, []);
    console.log("Verified session creation, edition-specific navigation, isolated checkout and restart with the built desktop host.");
  } finally {
    await host?.stop();
    win.destroy();
  }
}
app.whenReady().then(check).then(() => app.exit(0), error => { console.error(error); app.exit(1); });
app.on("quit", () => fs.rmSync(temp, { recursive: true, force: true }));
