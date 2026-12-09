// Run after building the desktop. Exercise the real Electron IPC path with an empty profile.
const { app, BrowserWindow, screen, session } = require("electron");
const assert = require("node:assert/strict");
const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const profile = mkdtempSync(join(tmpdir(), "shiproom-recovery-"));
app.setPath("appData", profile);
app.setPath("userData", profile);
app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ["https://*/*"] }, (_request, done) => done({ cancel: true }));
});
let dropWorkspace = true;
let dropped = 0;
app.on("web-contents-created", (_, wc) => {
  const send = wc.send.bind(wc);
  wc.send = (channel, message, ...rest) => {
    if (dropWorkspace && channel === "shiproom:engine" && message?.kind === "workspace") {
      dropped++;
      return;
    }
    send(channel, message, ...rest);
  };
});
require("../electron/main.cjs");
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(test, description) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    if (await test()) return;
    await pause(50);
  }
  console.error(await BrowserWindow.getAllWindows()[0]?.webContents.executeJavaScript("document.body.innerText.slice(0,340)"));
  throw Error("Timed out waiting for " + description);
}
const workspaceVisible = wc => wc.executeJavaScript('!!document.querySelector(".setup, .sidebar")').catch(() => false);
app.whenReady().then(async () => {
  await until(() => dropped > 0, "first workspace reply");
  const win = BrowserWindow.getAllWindows()[0], wc = win.webContents;
  const bounds = win.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  assert.ok(Math.abs(bounds.height - bounds.width * 9 / 16) <= 1, "Launch in 16:9 landscape");
  assert.ok(bounds.x >= area.x && bounds.y >= area.y &&
    bounds.x + bounds.width <= area.x + area.width && bounds.y + bounds.height <= area.y + area.height,
    "Keep the entire window in the usable desktop");
  dropWorkspace = false;
  await until(() => workspaceVisible(wc), "workspace after lost startup reply");
  const oldPid = wc.getOSProcessId();
  wc.forcefullyCrashRenderer();
  await until(() => wc.getOSProcessId() !== oldPid && workspaceVisible(wc), "new renderer with the workspace");
  if (process.platform === "darwin") {
    win.close();
    await until(() => BrowserWindow.getAllWindows().length === 0, "Mac window to close");
    app.emit("activate");
    await until(() => workspaceVisible(BrowserWindow.getAllWindows()[0].webContents), "reopened Mac window");
  }
  console.log("Recovered the lost workspace reply and renderer crash, and checked window reopen.");
}).then(() => app.exit(0), error => { console.error(error); app.exit(1); });
