import { describe, expect, it } from "vitest";
import { connectEngine, serveEngine, type Channel } from "@shiproom/engine-port";
import { library } from "@shiproom/role-packs";
import { createScriptedEngine, type KeyValue } from "./index";

// Time that only moves when the test says so.
function manualTime() {
  let t = 1_000_000;
  let queue: { at: number; fn: () => void }[] = [];
  return {
    now: () => t,
    schedule: (ms: number, fn: () => void) => { const e = { at: t + ms, fn }; queue.push(e); return () => { queue = queue.filter((x) => x !== e); }; },
    advance(ms: number) {
      const end = t + ms;
      for (;;) {
        const next = queue.filter((e) => e.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        queue = queue.filter((x) => x !== next); t = next.at; next.fn();
      }
      t = end;
    },
  };
}
function memory(): KeyValue & { data: Map<string, string>; full: boolean } {
  const data = new Map<string, string>();
  return {
    data, full: false,
    getItem: (k) => data.get(k) ?? null,
    setItem(k, v) { if (this.full) throw new Error("full"); data.set(k, v); },
    removeItem: (k) => { data.delete(k); },
  };
}
const team = () => ["orchestrator", "lead", "implementor"].map((id) => library.find((t) => t.id === id)!);
const started = (storage?: KeyValue) => {
  const time = manualTime();
  const engine = createScriptedEngine({ storage, now: time.now, schedule: time.schedule });
  engine.send({ type: "create-mission", id: "p1", name: "Field Notes", repo: "~/Code/field-notes", folder: "/Users/me/Code/field-notes", fresh: false, team: team() });
  return { engine, time, project: () => engine.snapshot().missions.find((m) => m.meta.id === "p1")! };
};

describe("the scripted engine", () => {
  it("starts empty for someone who has just installed it", () => {
    const ws = createScriptedEngine().snapshot();
    expect(ws.missions).toEqual([]);
    expect(ws.open).toBe("");
    expect(ws.demo).toBe(false);
    expect(ws.models.length).toBeGreaterThan(0);
    expect(ws.templates.length).toBe(library.length);
  });

  it("shows four sample projects in demo mode and saves none of it", () => {
    const storage = memory();
    const engine = createScriptedEngine({ demo: true, storage });
    expect(engine.snapshot().missions.map((m) => m.meta.name)).toEqual(["Lumen Reading", "Atlas API migration", "Harbor Invoices", "Portfolio site"]);
    engine.send({ type: "autonomy", what: "Change architecture", rule: "free" });
    engine.flush();
    expect(storage.data.size).toBe(0);
  });

  it("hands out the same workspace until something changes, and tells whoever listens", () => {
    const { engine } = started();
    const before = engine.snapshot();
    expect(engine.snapshot()).toBe(before);
    let told = 0;
    const stop = engine.subscribe(() => { told++; });
    engine.send({ type: "autonomy", what: "Change architecture", rule: "free" });
    expect(engine.snapshot()).not.toBe(before);
    expect(engine.snapshot().autonomy["Change architecture"]).toBe("free");
    expect(told).toBe(1);
    stop();
    engine.send({ type: "autonomy", what: "Change architecture", rule: "ask" });
    expect(told).toBe(1);
  });

  it("turns the first thing the owner says into a proposal with its estimate, and waits for approval", () => {
    const { engine, time, project } = started();
    expect(project().phase).toBe("ready");
    engine.send({ type: "say", project: "p1", text: "Add offline mode: download lessons, play without a network, and sync progress later" });
    expect(project().phase).toBe("drafting");
    time.advance(5000);
    expect(project().phase).toBe("plan-review");
    expect(project().proposal).toBe("milestone");
    expect(project().estimate?.span).toBe("about a week");
    expect(project().milestones[0].tasks.length).toBeGreaterThan(1);
    expect(project().meta.needsYou).toBe(1);

    engine.send({ type: "approve-plan", project: "p1" });
    expect(project().phase).toBe("active");
    expect(project().meta.needsYou).toBe(0);
    expect(project().team.find((r) => r.kind === "implementor")!.status).toBe("working");
  });

  it("asks one question back when there is too little to size", () => {
    const { engine, time, project } = started();
    engine.send({ type: "say", project: "p1", text: "offline mode" });
    expect(project().phase).toBe("ready");
    time.advance(1000);
    const last = project().events.at(-1)!;
    expect(last.from).toBe("Project Lead");
    expect(last.body).toMatch(/Tell me a little more/);
  });

  it("checks the impact of a change to an approved plan before anything is done", () => {
    const { engine, time, project } = started();
    engine.send({ type: "say", project: "p1", text: "Add a settings screen with a dark mode switch" });
    time.advance(5000);
    engine.send({ type: "approve-plan", project: "p1" });
    engine.send({ type: "say", project: "p1", text: "Switch the whole app to Python instead" });
    expect(project().impacts.at(-1)!.status).toBe("assessing");
    time.advance(3000);
    const impact = project().impacts.at(-1)!;
    expect(impact.status).toBe("pending");
    engine.send({ type: "impact-resolve", project: "p1", id: impact.id, outcome: "cancelled" });
    expect(project().impacts.at(-1)!.status).toBe("cancelled");
  });

  it("gives every member of a new team an id of its own, and lets one be added later", () => {
    const { engine, project } = started();
    const ids = project().team.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    engine.send({ type: "add-role", project: "p1", template: library.find((t) => t.id === "qa")! });
    expect(project().team).toHaveLength(4);
    expect(project().team.at(-1)!.authority).toBe("read");
  });

  it("holds the sample projects still until the owner is looking, then lets their work move on", () => {
    const time = manualTime();
    const engine = createScriptedEngine({ demo: true, now: time.now, schedule: time.schedule });
    const before = engine.snapshot();
    time.advance(120_000);
    expect(engine.snapshot()).toBe(before);

    engine.send({ type: "look", project: "lumen", view: "briefing" });
    const lumen = () => engine.snapshot().missions.find((m) => m.meta.id === "lumen")!;
    expect(lumen().unseen).not.toContain("briefing");
    const events = lumen().events.length;
    time.advance(120_000);
    expect(lumen().events.length).toBeGreaterThan(events);

    engine.send({ type: "look-away" });
    const paused = engine.snapshot();
    time.advance(120_000);
    expect(engine.snapshot()).toBe(paused);
  });

  it("records a decision, takes it off what needs the owner, and writes it into the plan's history", () => {
    const engine = createScriptedEngine({ demo: true });
    const atlas = () => engine.snapshot().missions.find((m) => m.meta.id === "atlas")!;
    const needs = atlas().meta.needsYou;
    engine.send({ type: "decide", project: "atlas", id: "a1", option: "cut" });
    expect(atlas().answers.a1).toBe("cut");
    expect(atlas().meta.needsYou).toBe(needs - 1);
    expect(atlas().history[0].title).toMatch(/Ship Dec 4/);
  });

  it("brings back what the owner made after a relaunch, and the project that was open", () => {
    const storage = memory();
    const first = started(storage);
    first.engine.send({ type: "create-mission", id: "p2", name: "Second", repo: "~/Code/second", folder: "/Users/me/Code/second", fresh: true, team: team() });
    first.engine.send({ type: "look", project: "p1", view: "plan" });
    first.engine.send({ type: "autonomy", what: "Change architecture", rule: "review" });
    first.engine.flush();

    const again = createScriptedEngine({ storage }).snapshot();
    expect(again.missions.map((m) => m.meta.id)).toEqual(["p2", "p1"]);
    expect(again.open).toBe("p1");
    expect(again.autonomy["Change architecture"]).toBe("review");
    expect(again.notice).toBeNull();
  });

  it("saves by itself shortly after a change", () => {
    const storage = memory();
    const { time } = started(storage);
    expect(storage.data.size).toBe(0);
    time.advance(300);
    expect(JSON.parse(storage.data.get("shiproom.workspace")!).missions).toHaveLength(1);
  });

  it("picks up a request that was still being sized when the app closed", () => {
    const storage = memory();
    const first = started(storage);
    first.engine.send({ type: "say", project: "p1", text: "Add a settings screen with a dark mode switch" });
    first.engine.flush();

    const time = manualTime();
    const engine = createScriptedEngine({ storage, now: time.now, schedule: time.schedule });
    expect(engine.snapshot().missions[0].phase).toBe("drafting");
    time.advance(3000);
    expect(engine.snapshot().missions[0].phase).toBe("plan-review");
  });

  it("tells the owner once when it cannot save", () => {
    const storage = memory();
    storage.full = true;
    const { engine } = started(storage);
    engine.flush();
    const notice = engine.snapshot().notice;
    expect(notice?.text).toMatch(/couldn't save/);
    engine.flush();
    expect(engine.snapshot().notice).toBe(notice);
  });

  it("says so when saved projects cannot be read, and keeps the data", () => {
    const storage = memory();
    storage.data.set("shiproom.workspace", "{not json");
    const ws = createScriptedEngine({ storage }).snapshot();
    expect(ws.missions).toEqual([]);
    expect(ws.notice?.text).toMatch(/couldn't be read/);
    expect(storage.data.get("shiproom.workspace.unreadable")).toBe("{not json");
  });

  it("does nothing more once stopped", () => {
    const { engine, time, project } = started();
    engine.send({ type: "say", project: "p1", text: "Add a settings screen with a dark mode switch" });
    engine.stop();
    time.advance(60_000);
    expect(project().phase).toBe("drafting");
    engine.send({ type: "approve-plan", project: "p1" });
    expect(project().phase).toBe("drafting");
  });

  it("writes what was still unsaved when it is stopped", () => {
    const storage = memory();
    const { engine } = started(storage);
    expect(storage.data.size).toBe(0);
    engine.stop();
    expect(JSON.parse(storage.data.get("shiproom.workspace")!).missions).toHaveLength(1);
  });

  it("tells the owner when storage is refused altogether", () => {
    const refused: KeyValue = {
      getItem: () => { throw new Error("storage is blocked"); },
      setItem: () => { throw new Error("storage is blocked"); },
      removeItem: () => { throw new Error("storage is blocked"); },
    };
    const { engine, time } = started(refused);
    expect(engine.snapshot().notice).toBeNull();
    time.advance(300);
    expect(engine.snapshot().notice?.text).toMatch(/couldn't save/);
  });

  it("changes nothing, and tells nobody, when what a command names is not there", () => {
    const time = manualTime();
    const engine = createScriptedEngine({ demo: true, now: time.now, schedule: time.schedule });
    const before = engine.snapshot();
    let told = 0;
    engine.subscribe(() => { told++; });
    engine.send({ type: "decide", project: "atlas", id: "no-such-decision", option: "cut" });
    engine.send({ type: "decide", project: "atlas", id: "a1", option: "no-such-option" });
    engine.send({ type: "discuss", project: "atlas", id: "no-such-decision", text: "Why?" });
    engine.send({ type: "note-act", project: "lumen", csId: "no-such-change", path: "a.ts", line: 1, role: "Architect", act: "apply" });
    engine.send({ type: "impact-resolve", project: "lumen", id: "no-such-check", outcome: "confirmed" });
    engine.send({ type: "agent-pause", project: "lumen", roleId: "no-such-agent" });
    engine.send({ type: "remove-role", project: "lumen", roleId: "no-such-agent" });
    engine.send({ type: "approve-plan", project: "no-such-project" });
    engine.send({ type: "look", project: "no-such-project", view: "plan" });
    engine.send({ type: "remove-mission", id: "no-such-project" });
    engine.send({ type: "remove-template", id: "no-such-template" });
    engine.send({ type: "provider-fix", id: "no-such-tool" });
    engine.send({ type: "autonomy", what: "constructor", rule: "free" });
    time.advance(10_000);
    expect(engine.snapshot()).toBe(before);
    expect(told).toBe(0);
  });

  it("keeps an approved plan as it is: it cannot be edited or approved again", () => {
    const { engine, time, project } = started();
    engine.send({ type: "say", project: "p1", text: "Add a settings screen with a dark mode switch" });
    time.advance(5000);
    engine.send({ type: "approve-plan", project: "p1" });
    const approved = engine.snapshot();
    engine.send({ type: "set-milestones", project: "p1", milestones: [] });
    engine.send({ type: "set-deadline", project: "p1", deadline: "Jan 1", daysLeft: 30 });
    engine.send({ type: "approve-plan", project: "p1" });
    expect(engine.snapshot()).toBe(approved);
    expect(project().milestones.length).toBeGreaterThan(0);
  });

  it("makes one project when the same request to create it arrives twice", () => {
    const { engine } = started();
    engine.send({ type: "create-mission", id: "p1", name: "Field Notes", repo: "~/Code/field-notes", folder: "/Users/me/Code/field-notes", fresh: false, team: team() });
    expect(engine.snapshot().missions).toHaveLength(1);
  });

  it("tells nobody while nothing is happening", () => {
    const time = manualTime();
    const engine = createScriptedEngine({ demo: true, now: time.now, schedule: time.schedule });
    engine.send({ type: "look", project: "lumen", view: "plan" });
    time.advance(600_000); // every review finishes and every ready change merges
    engine.send({ type: "look", project: "lumen", view: "plan" }); // what merged is seen
    const settled = engine.snapshot();
    let told = 0;
    engine.subscribe(() => { told++; });
    engine.send({ type: "look", project: "lumen", view: "plan" });
    time.advance(600_000);
    expect(told).toBe(0);
    expect(engine.snapshot()).toBe(settled);
  });

  it("works the same from the far side of a channel", async () => {
    const time = manualTime();
    const engine = createScriptedEngine({ demo: true, now: time.now, schedule: time.schedule });
    const end = <In, Out>(mine: Set<(m: In) => void>, theirs: Set<(m: Out) => void>): Channel<In, Out> => ({
      post: (m) => { const copy = JSON.parse(JSON.stringify(m)) as Out; void Promise.resolve().then(() => { for (const h of [...theirs]) h(copy); }); },
      listen: (h) => { mine.add(h); return () => { mine.delete(h); }; },
    });
    const a = new Set<(m: never) => void>(), b = new Set<(m: never) => void>();
    serveEngine(engine, end(a, b) as never);
    const remote = await connectEngine(end(b, a) as never);
    expect(remote.snapshot().missions).toHaveLength(4);

    remote.send({ type: "decide", project: "atlas", id: "a1", option: "move" });
    for (let i = 0; i < 6; i++) await Promise.resolve();
    expect(remote.snapshot().missions.find((m) => m.meta.id === "atlas")!.answers.a1).toBe("move");
  });
});
