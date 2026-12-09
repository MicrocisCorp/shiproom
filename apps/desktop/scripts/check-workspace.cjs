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
mission.sessionTitle = "Long conversation title that belongs in the sidebar";
mission.meta.goal = "C".repeat(180);
mission.milestones.find(ms => ms.tasks.length).tasks[0].title = "LongTaskName".repeat(25);
Object.assign(mission, { phase: "active", proposal: "milestone", requirements: [], decisions: [] });
const snapshot = (project = mission) => ({
  ...workspace, open: project.meta.id, missions: [project], scripted: false, runsTeam: true, sessionsEnabled: true, demo: false,
});
ipcMain.handle("workspace", () => snapshot());
const resumeCommands = [];
ipcMain.on("test-command", (_, command) => {
  if (command.type === "retry-task" || command.type === "pause-team") resumeCommands.push(command);
});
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
  ipcRenderer.on("workspace-update", (_, message) => listener?.(message));
  contextBridge.exposeInMainWorld("shiproom", {
    specifications: {
      list: () => ipcRenderer.invoke("spec-list"),
      save: (_, ...args) => ipcRenderer.invoke("spec-save", ...args),
      read: (_, file) => ipcRenderer.invoke("spec-read", file),
    },
    engine: {
      listen(callback) { listener = callback; return () => { listener = undefined; }; },
      post(message) {
        if (message.kind === "command") ipcRenderer.send("test-command", message.command);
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
  async function checkOverview(open) {
    const layout = await evaluate(`(() => {
      const box = selector => document.querySelector(selector)?.getBoundingClientRect().toJSON();
      return {
        header: box(".project-topbar"), tabs: box(".tabs"), controls: box('[aria-label="Session controls"]'),
        feed: box(".feed-col"), panel: box("#team-pulse"), divider: box(".pane-edge.right"),
        lastTabEdge: Math.max(...Array.from(document.querySelectorAll(".tabs .tab"), tab => tab.getBoundingClientRect().right)),
      };
    })()`);
    const { header, tabs, controls, feed, panel, divider, lastTabEdge } = layout;
    assert.equal(!!panel, open);
    assert.equal(!!divider, open);
    const edge = open ? panel.left : header.right;
    assert.equal(tabs.right, edge);
    assert.equal(controls.right, edge);
    assert.equal(feed.right, edge);
    assert.ok(lastTabEdge <= edge, "Every tab fits before the sidebar");
    if (open) {
      assert.equal(panel.top, header.bottom);
      assert.equal(panel.right, header.right);
      assert.equal(panel.bottom, feed.bottom);
      assert.equal(divider.top, panel.top);
      assert.equal(divider.bottom, panel.bottom);
    }
  }
  try {
    for (const theme of ["dark", "light"]) {
      nativeTheme.themeSource = theme;
      for (const [width, height] of [[1120, 720], [1440, 900], [1920, 1080]]) {
        win.setContentSize(width, height);
        for (const view of ["briefing", "agents", "changes", "plan", "decisions", "catches", "settings"]) {
          await open(view);
          if (view === "briefing") {
            await checkOverview(true);
            assert.equal(await evaluate('document.querySelector(".tabs").querySelectorAll("[role=tab]").length'), 6);
            assert.equal(await evaluate('document.querySelector(".project-topbar").innerText.includes(' + JSON.stringify(mission.sessionTitle) + ')'), false);
            const sidebarEdges = await evaluate(`(() => {
              const add = document.querySelector('#projects button[title="New session"]');
              const row = document.querySelector('#projects [aria-current="page"]');
              const right = el => el.getBoundingClientRect().right;
              return [right(add) - right(row), right(add.querySelector("svg")) - right(row.lastElementChild)];
            })()`);
            assert.ok(sidebarEdges.every(delta => Math.abs(delta) <= 1), "Sidebar right-edge offsets: " + sidebarEdges);
            const gutters = await evaluate(`(() => {
              const rect = selector => document.querySelector(selector).getBoundingClientRect();
              const col = rect(".feed-col");
              return [".feed-inner", ".composer"].flatMap(selector => {
                const item = rect(selector);
                return [item.left - col.left, col.right - item.right];
              });
            })()`);
            const chatWidth = await evaluate('document.querySelector(".feed-col").clientWidth');
            const expectedGutter = Math.min(64, Math.max(32, chatWidth * 0.07));
            assert.ok(gutters.every(px => Math.abs(px - expectedGutter) <= 2), "Chat gutters: " + gutters);
          }
          if (view === "plan") await until('!!document.querySelector(".ms-task")');
          const overflow = await evaluate(`[document.body, ...document.querySelectorAll(".ms-task,.plan-navigation")]
            .filter(el => el.scrollWidth > el.clientWidth + 2).map(el => el.className || el.tagName)`);
          assert.deepEqual(overflow, [], theme + " " + width + " " + view);
        }
      }
    }
    mission.paused = true;
    Object.assign(mission.team.find(r => r.kind === "implementor"), { status: "blocked", task: "Blocked on 1.2" });
    Object.assign(mission.team.find(r => r.kind === "lead"), { status: "idle", task: "Reviewed 1.1" });
    Object.assign(mission.team.find(r => r.kind === "reviewer"), { status: "idle", task: "Waiting for its next step" });
    mission.meta.deadline = "Dec 17";
    mission.estimate = { minutes: 20, span: "20 minutes", finish: "Dec 17" };
    await open("briefing");
    assert.match(await evaluate('document.querySelector(".project-facts").innerText'), /Due Dec 17/);
    const overviewSummary = 'document.querySelector("#team-pulse > section").innerText';
    assert.match(await evaluate(overviewSummary), /Estimated runtime · 20 minutes/);
    assert.doesNotMatch(await evaluate(overviewSummary), /Paused|Due Dec 17/);
    const rosterTitles = 'Array.from(document.querySelectorAll("#team-pulse .pulse-member > :first-child"), el => el.textContent).sort()';
    const specialists = mission.team.filter(role => role.kind !== "orchestrator").map(role => role.title).sort();
    assert.ok(specialists.length > 0);
    assert.deepEqual(await evaluate(rosterTitles), specialists);
    for (const [text, icon, tone] of [
      ["Blocked on 1.2", ".lucide-octagon-x", "text-risk"],
      ["Reviewed 1.1", ".lucide-check", "text-ok"],
      ["Waiting for its next step", ".lucide-clock-3", "text-waiting"],
    ]) {
      const status = await evaluate(`(() => {
        const line = [...document.querySelectorAll("#team-pulse .pulse-member + span")]
          .find(el => el.lastElementChild.textContent === ${JSON.stringify(text)});
        const mark = line?.querySelector(${JSON.stringify(icon)});
        return !!mark && line.classList.contains(${JSON.stringify(tone)}) && getComputedStyle(mark).color === getComputedStyle(line.lastElementChild).color;
      })()`);
      assert.ok(status, text + " has its matching icon and color");
    }
    mission.meta.deadline = "";
    delete mission.estimate;
    win.setContentSize(1120, 720);
    await open("briefing");
    assert.equal(await evaluate(`document.querySelector('[aria-label="Team status"]').textContent.trim()`), "Paused");
    assert.equal(await evaluate('document.querySelector("#team-pulse > section:first-child h2")?.textContent'), "Caught so far");
    const overviewText = 'document.querySelector("#team-pulse").innerText';
    assert.doesNotMatch(await evaluate(overviewText), /Needs you|Nothing waiting on you/);
    const impact = { id: "fixture-impact", request: "Review the schedule change", time: "12:00", status: "assessing",
      verdict: "caution", stance: "", metrics: [], alternatives: [], changes: [], risks: [], basis: [], asIsProjected: "Dec 18", asIsDeltaDays: 1 };
    mission.impacts = [impact];
    const briefingBadge = 'document.querySelector(".tabs [aria-selected=true] .count")?.textContent ?? ""';
    await open("briefing");
    assert.doesNotMatch(await evaluate(overviewText), /Needs you/);
    assert.equal(await evaluate(briefingBadge), "");
    impact.status = "pending";
    await open("briefing");
    assert.match(await evaluate(overviewText), /Needs you/);
    assert.match(await evaluate(overviewText), /Review the schedule change/);
    assert.equal(await evaluate(briefingBadge), "1");
    impact.status = "confirmed";
    await open("briefing");
    assert.doesNotMatch(await evaluate(overviewText), /Needs you/);
    assert.equal(await evaluate(briefingBadge), "");
    const divider = 'document.querySelector(".pane-edge.right")';
    await evaluate(divider + '.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }))');
    await until(divider + '.getAttribute("aria-valuenow") === ' + divider + '.getAttribute("aria-valuemax")');
    await checkOverview(true);
    const toggle = `document.querySelector('[aria-controls="team-pulse"]')`;
    await evaluate(toggle + ".click()");
    await until('!document.querySelector("#team-pulse")');
    await checkOverview(false);
    await evaluate(toggle + ".click()");
    await until('document.querySelector("#team-pulse")');
    await checkOverview(true);
    // Keep this Briefing mounted as the engine publishes new activity.
    let version = 1;
    const publish = project => win.webContents.send("workspace-update", { kind: "workspace", version: ++version, workspace: snapshot(project) });
    const quiet = { ...mission, phase: "ready", paused: false, catches: [], impacts: [], events: [], milestones: [], team: [] };
    publish(quiet);
    await until("!" + toggle);
    await checkOverview(false);
    quiet.team = mission.team.map(role => ({ ...role, status: "idle" }));
    publish(quiet);
    await until('document.querySelector("#team-pulse .agent-state-idle")');
    assert.deepEqual(await evaluate(rosterTitles), specialists);
    quiet.phase = "active";
    quiet.milestones = [{ ...mission.milestones[0], state: "done" }, { ...mission.milestones[0], id: "empty", state: "active", tasks: [] }];
    const worker = quiet.team.find(role => role.kind === "implementor");
    worker.status = "working";
    worker.task = "Building the feature";
    worker.title = "Full-Stack Engineer";
    worker.reportedModel = "claude-fable-5-2";
    publish(quiet);
    await until('document.querySelector("#team-pulse .agent-state-working")');
    assert.deepEqual(await evaluate(rosterTitles), quiet.team.filter(role => role.kind !== "orchestrator").map(role => role.title).sort());
    assert.match(await evaluate(overviewText), /Building/);
    assert.doesNotMatch(await evaluate(overviewText), /Current milestone|Problems/);
    for (const [key, limit] of [["Home", "min"], ["End", "max"]]) {
      await evaluate(divider + '.dispatchEvent(new KeyboardEvent("keydown", { key: ' + JSON.stringify(key) + ', bubbles: true }))');
      await until(divider + '.getAttribute("aria-valuenow") === ' + divider + '.getAttribute("aria-value' + limit + '")');
      const identity = await evaluate(`(() => {
        const member = document.querySelector("#team-pulse .pulse-member");
        const [role, model] = member.children;
        const m = model.getBoundingClientRect(), r = role.getBoundingClientRect();
        return {
          model: model.textContent, role: role.textContent, modelFits: model.scrollWidth <= model.clientWidth + 1,
          roleFits: role.scrollWidth <= role.clientWidth + 1, sameLine: Math.abs(m.bottom - r.bottom) <= 2,
          ordered: r.right <= m.left && r.width > 0 && m.right <= member.getBoundingClientRect().right + 1,
          statusBelow: member.nextElementSibling.getBoundingClientRect().top >= member.getBoundingClientRect().bottom,
        };
      })()`);
      assert.equal(identity.model, "(Fable 5.2)");
      assert.equal(identity.role, worker.title);
      assert.ok(identity.modelFits && identity.sameLine && identity.ordered && identity.statusBelow, "Role and model share one line above the status at " + limit + " width");
      if (limit === "max") assert.ok(identity.roleFits);
    }
    await evaluate(toggle + ".click()");
    await until('!document.querySelector("#team-pulse")');
    publish({ ...quiet, team: [] });
    await until("!" + toggle);
    publish(mission);
    await until(toggle + '?.getAttribute("aria-expanded") === "false"');
    await checkOverview(false);
    win.setContentSize(1920, 1080);
    const held = mission.milestones.flatMap(ms => ms.tasks)[0];
    Object.assign(held, { state: "blocked", waitsOn: undefined, note: "The engineer stopped. Try it again from the plan, or tell the Project Lead what to change." });
    const resumeButton = `document.getElementById(${JSON.stringify("task-" + held.id)}).querySelector('button[aria-label^="Resume"]')`;
    await open("plan");
    assert.equal(await evaluate(resumeButton + ".innerText"), "Resume team");
    assert.equal(await evaluate(resumeButton + ".disabled"), false);
    assert.match(await evaluate(resumeButton + '.closest(".ms-task").innerText'), /Resume the task from the plan/);
    await evaluate(resumeButton + ".click()");
    await until('document.body.innerText.includes("Resuming team…")');
    const resumeTeam = { type: "pause-team", paused: false, project: mission.meta.id };
    assert.deepEqual(resumeCommands, [resumeTeam]);
    mission.paused = false;
    await open("plan");
    assert.equal(await evaluate(resumeButton + ".innerText"), "Resume");
    assert.equal(await evaluate(resumeButton + ".disabled"), false);
    await evaluate(resumeButton + ".click()");
    await until('document.body.innerText.includes("Resuming task ' + held.id + '")');
    assert.deepEqual(resumeCommands, [resumeTeam, { type: "retry-task", task: held.id, project: mission.meta.id }]);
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
