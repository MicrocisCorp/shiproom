// Run after building: pnpm --filter @shiproom/desktop exec electron scripts/check-workspace.cjs
const { app, BrowserWindow, ipcMain, nativeTheme } = require("electron");
const { buildSync } = require("esbuild");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: pause } = require("node:timers/promises");

const root = path.resolve(__dirname, "../../..");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "shiproom-workspace-test-"));
app.setPath("userData", path.join(temp, "profile"));
const fixture = path.join(temp, "fixture.cjs");
buildSync({
  stdin: {
    contents: 'export { createScriptedEngine } from "./packages/engine-scripted/src/engine"; export * as specs from "./apps/desktop/host/specifications";',
    resolveDir: root,
  },
  bundle: true, platform: "node", format: "cjs", outfile: fixture,
});
const { createScriptedEngine, specs } = require(fixture);
const workspace = createScriptedEngine({ demo: true }).snapshot();
const mission = structuredClone(workspace.missions.find(m => m.milestones.some(ms => ms.tasks.length)));
mission.meta.goal = "C".repeat(180);
mission.milestones.find(ms => ms.tasks.length).tasks[0].title = "LongTaskName".repeat(25);
Object.assign(mission, { phase: "active", proposal: "milestone", requirements: [], decisions: [] });
ipcMain.handle("workspace", () => ({
  ...workspace, open: mission.meta.id, missions: [mission], scripted: false, runsTeam: true, demo: false,
}));
const specPath = "specs/001-feature/spec.md";
let releaseRead, startedRead;
const readStarted = new Promise(resolve => { startedRead = resolve; });
const readGate = new Promise(resolve => { releaseRead = resolve; });
ipcMain.handle("spec-save", (_, ...args) => specs.saveSpecification(temp, ...args));
ipcMain.handle("spec-list", () => specs.discoverSpecifications(temp));
ipcMain.handle("spec-read", async (_, file) => {
  startedRead();
  await readGate;
  return specs.featureDocuments(temp, file);
});
const preload = path.join(temp, "preload.cjs");
fs.writeFileSync(preload, `
  const { contextBridge, ipcRenderer } = require("electron");
  let listener;
  contextBridge.exposeInMainWorld("shiproom", {
    specifications: {
      list: () => ipcRenderer.invoke("spec-list"),
      save: (_, ...args) => ipcRenderer.invoke("spec-save", ...args),
      read: (_, file) => ipcRenderer.invoke("spec-read", file),
    },
    engine: {
      listen(callback) { listener = callback; return () => { listener = undefined; }; },
      post(message) {
        if (message.kind === "hello") ipcRenderer.invoke("workspace").then(workspace =>
          listener?.({kind:"workspace", workspace, version:1}));
      },
    },
  });`);

async function check() {
  await specs.saveSpecification(temp, specPath, null, "# Feature\n");
  const win = new BrowserWindow({ show: false, webPreferences: { preload } });
  const evaluate = expr => win.webContents.executeJavaScript(expr);
  const errors = [];
  win.webContents.on("console-message", event => {
    if (event.level === "error") errors.push(event.message);
  });
  async function until(expr) {
    for (let i = 0; i < 100; i++) {
      if (await evaluate("Boolean(" + expr + ")")) return;
      await pause(30);
    }
    throw Error("Timed out waiting for " + expr);
  }
  async function open(view) {
    await win.loadFile(path.join(__dirname, "../dist/index.html"), { query: { view } });
    await until('!!document.querySelector(".content") && document.body.innerText.trim().length > 40');
    await evaluate("document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))))");
  }
  try {
    for (const theme of ["dark", "light"]) {
      nativeTheme.themeSource = theme;
      for (const [width, height] of [[1120, 720], [1440, 900], [1920, 1080]]) {
        win.setContentSize(width, height);
        for (const view of ["briefing", "agents", "changes", "plan", "decisions", "catches", "settings"]) {
          await open(view);
          if (view === "plan") await until('!!document.querySelector(".ms-task")');
          const overflow = await evaluate(`[document.body, ...document.querySelectorAll(".ms-task,.plan-navigation")]
            .filter(el => el.scrollWidth > el.clientWidth + 2).map(el => el.className || el.tagName)`);
          assert.deepEqual(overflow, [], theme + " " + width + " " + view);
        }
      }
    }
    await open("plan");
    await evaluate('document.querySelector("#tab-specs").click()');
    await until('document.querySelector("#panel-specs select")?.options.length > 1');
    const select = value => evaluate(`(() => {
      const el = document.querySelector("#panel-specs select");
      el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await select(specPath);
    await until('document.querySelector("#panel-specs").innerText.includes("Reading documents")');
    await Promise.race([readStarted, pause(3000).then(() => { throw Error("Spec read never started"); })]);
    await select("");
    releaseRead();
    await until('!document.querySelector("#panel-specs").innerText.includes("Reading documents")');
    await select(specPath);
    const button = label => `[...document.querySelectorAll("button")].find(el => el.innerText === ${JSON.stringify(label)})`;
    await until(button("Edit document"));
    await evaluate(button("Edit document") + ".click()");
    await until('!!document.querySelector("dialog[open] #spec-title")');
    await evaluate(`(() => {
      const input = document.querySelector("#spec-title");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "My draft");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await evaluate(button("Cancel") + ".click()");
    await until(button("Keep writing"));
    await evaluate(button("Keep writing") + ".click()");
    fs.writeFileSync(path.join(temp, specPath), "# Changed on disk\n");
    await evaluate(button("Save changes") + ".click()");
    await until('!!document.querySelector("dialog [role=alert]")');
    assert.equal(await evaluate('document.querySelector("#spec-title").value'), "My draft");
    assert.equal(fs.readFileSync(path.join(temp, specPath), "utf8"), "# Changed on disk\n");
    await evaluate(button("Cancel") + ".click()");
    await evaluate(button("Discard") + ".click()");
    await until('!document.querySelector("dialog[open]")');
    assert.deepEqual(errors, []);
    console.log("Passed 42 workspace layouts and spec read, draft and conflict journeys.");
  } finally {
    win.destroy();
  }
}
app.whenReady().then(check).then(() => app.exit(0), error => { console.error(error); app.exit(1); });
app.on("quit", () => fs.rmSync(temp, { recursive: true, force: true }));
