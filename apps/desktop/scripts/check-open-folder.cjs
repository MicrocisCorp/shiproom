// Exercise the installed menu, preload, folder scan and setup UI with a temporary workspace.
const { app, BrowserWindow, Menu, dialog } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "shiproom-open-folder-"));
const folder = path.join(temp, "Folder fixture");
fs.mkdirSync(folder);
app.setPath("appData", temp);
app.setPath("userData", path.join(temp, "profile"));
process.env.SHIPROOM_DEMO = "1";
process.env.SHIPROOM_POSTHOG_PROJECT_TOKEN = "";
delete process.env.SHIPROOM_DEV_URL;
let pick, dialogs = 0;
dialog.showOpenDialog = async (_win, options) => {
  assert.equal(options.title, "Open Folder");
  assert.ok(options.properties.includes("openDirectory"));
  dialogs++;
  return { canceled: !pick, filePaths: pick ? [pick] : [] };
};
require("../electron/main.cjs");

async function waitFor(test, description) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    if (await test()) return;
    await delay(30);
  }
  const win = BrowserWindow.getAllWindows()[0];
  const page = await win?.webContents.executeJavaScript("document.body.innerText.slice(0, 480)").catch(() => "");
  throw Error("Timed out waiting for " + description + "\n" + page);
}

async function check() {
  const file = Menu.getApplicationMenu().items.find(item => item.role === "filemenu");
  const open = file?.submenu.getMenuItemById("open-folder");
  assert.equal(open?.label, "Open Folder…");
  assert.equal(open.accelerator, "CmdOrCtrl+O");
  let win = BrowserWindow.getAllWindows()[0];
  const js = source => win.webContents.executeJavaScript(source);
  const until = source => waitFor(() => js("Boolean(" + source + ")"), source);
  const heading = 'document.querySelector("#setup-title")?.textContent';
  const click = label => js('Array.from(document.querySelectorAll(".setup button")).find(b => b.textContent.trim() === ' + JSON.stringify(label) + ').click()');
  await win.loadFile(path.join(__dirname, "../dist/index.html"), { query: { demo: "1", "first-run": "1" } });
  await until(heading + ' === "Welcome to Shiproom"');
  open.click();
  await waitFor(() => dialogs === 1, "one folder picker");
  assert.equal(await js(heading), "Welcome to Shiproom");

  pick = folder;
  open.click();
  await until(heading + ' === "Folder fixture"');
  assert.ok(await js('Array.from(document.querySelectorAll(".setup button")).some(b => b.textContent.trim() === "Change folder")'));
  await click("Lean pair");
  await click("Continue");
  await until(heading + ' === "How this team works"');
  await click("Start");
  await until('!document.querySelector(".setup") && document.querySelector(".project-heading h1")?.textContent === "Folder fixture"');
  const sidebar = 'document.querySelector("#projects")';
  assert.doesNotMatch(await js(sidebar + '.innerText'), /Add a project|Open Folder/);
  const countProjects = () => js('Array.from(document.querySelectorAll("#projects button")).filter(b => b.textContent.includes("Folder fixture")).length');
  assert.equal(await countProjects(), 1);
  const composer = 'document.querySelector(".composer textarea")';
  await until(composer);
  await js(composer + '.focus(); document.execCommand("insertText", false, "Draft to keep")');
  pick = null;
  open.click();
  await waitFor(() => dialogs === 3, "cancel from the current project");
  assert.equal(await js(composer + '.value'), "Draft to keep");
  pick = folder;
  open.click();
  await waitFor(() => dialogs === 4, "reopen the same folder");
  await until(composer + '?.value === "Draft to keep" && !document.querySelector(".setup")');
  await js('Array.from(document.querySelectorAll("#projects button")).find(b => b.textContent.includes("Lumen Reading")).click()');
  await until('document.querySelector(".project-heading h1")?.textContent === "Lumen Reading"');
  open.click();
  await until('document.querySelector(".project-heading h1")?.textContent === "Folder fixture" && !document.querySelector(".setup")');
  assert.equal(await countProjects(), 1);

  if (process.platform === "darwin") {
    win.close();
    await waitFor(() => BrowserWindow.getAllWindows().length === 0, "window to close");
    open.click();
    win = BrowserWindow.getAllWindows()[0];
    await until(heading + ' === "Folder fixture"');
    assert.equal(dialogs, 6);
  }
  console.log("Verified File → Open Folder through Electron, including cancellation, team setup, draft preservation and reopening.");
}
app.whenReady().then(check).then(() => app.exit(0), error => { console.error(error); app.exit(1); });
app.on("quit", () => fs.rmSync(temp, { recursive: true, force: true }));
