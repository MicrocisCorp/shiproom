import { describe, expect, it } from "vitest";
import type { Clock, LogStore } from "@shiproom/host-port";
import type { AgentEvent, Command, MissionState, SessionSpec } from "@shiproom/protocol";
import { scriptedProvider, type AgentProvider, type ScriptedOptions } from "@shiproom/provider-port";
import { library } from "@shiproom/role-packs";
import type { Conductor, Crew } from "@shiproom/team-port";
import { createSoloEngine } from "./engine";

// The engine knows no platform, so neither do its types; the test runner gives it a timer.
declare function setTimeout(fn: () => void, ms: number): unknown;
const macrotask = (fn: () => void) => { setTimeout(fn, 0); };

// ---------- the machine, in a few lines of memory ----------
function memoryLogs() {
  const kept = new Map<string, unknown[]>();
  const store: LogStore & { kept: Map<string, unknown[]>; failing: boolean } = {
    kept, failing: false,
    list: async () => [...kept.keys()],
    read: async (name) => ({ entries: [...(kept.get(name) ?? [])], unreadable: 0 }),
    append: async (name, entries) => { if (store.failing) throw new Error("disk full"); kept.set(name, [...(kept.get(name) ?? []), ...structuredCloneish(entries)]); },
    remove: async (name) => { kept.delete(name); },
  };
  return store;
}
const structuredCloneish = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

function manualClock(start = new Date(2026, 11, 3, 10, 0).getTime()) {
  let now = start;
  let timers: { at: number; fn: () => void }[] = [];
  const clock: Clock & { tick(ms: number): void } = {
    now: () => now,
    after: (ms, fn) => { const t = { at: now + ms, fn }; timers.push(t); return () => { timers = timers.filter((x) => x !== t); }; },
    tick(ms) {
      const until = now + ms;
      for (;;) {
        const next = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        timers = timers.filter((t) => t !== next);
        now = next.at;
        next.fn();
      }
      now = until;
    },
  };
  return clock;
}

const USED = { input: 100, output: 20, cacheRead: 1000, cacheWrite: 0 };
const answer = (text: string, message = "m1"): AgentEvent[] => [
  { type: "writing", message, text: text.slice(0, 4) },
  { type: "said", message, text },
  { type: "turn-finished", usage: USED, costUsd: 0.01, interrupted: false },
];
const T = (id: string) => library.find((t) => t.id === id)!;
const create: Command = { type: "create-mission", id: "p1", name: "Field Notes", repo: "~/Code/field-notes", folder: "/Users/me/Code/field-notes", fresh: false, team: [T("orchestrator"), T("lead")] };

async function setup(script: Partial<ScriptedOptions> = {}, given?: { logs?: ReturnType<typeof memoryLogs>; clock?: ReturnType<typeof manualClock>; providers?: AgentProvider[] }) {
  const logs = given?.logs ?? memoryLogs();
  const clock = given?.clock ?? manualClock();
  let turns = 0;
  const provider = scriptedProvider({ turn: (text) => answer(`You said: ${text}`, `m${++turns}`), ...script });
  const errors: string[] = [];
  let n = 0;
  const engine = await createSoloEngine({ providers: given?.providers ?? [provider], logs, clock, onError: (what) => errors.push(what), id: () => `id${++n}` });
  const project = (): MissionState => engine.snapshot().missions.find((m) => m.meta.id === "p1")!;
  const lead = () => project().team.find((r) => r.kind === "orchestrator")!;
  // Everything already under way finishes: the tool's look and the writes behind it are promises, not timers.
  const settled = () => new Promise<void>((resolve) => macrotask(resolve));
  return { engine, provider, logs, clock, errors, project, lead, settled };
}
const kinds = (logs: ReturnType<typeof memoryLogs>, name = "project-p1") => (logs.kept.get(name) ?? []).map((f) => (f as { type: string }).type);

describe("the one-agent engine", () => {
  it("remembers an opened decision tab until another decision arrives", async () => {
    const initial = await setup();
    initial.engine.send(create);
    await initial.engine.stop();
    const { logs } = initial;
    const decision = { type: "decision-raised", at: 100, id: "d1", role: "orchestrator", kind: "scope",
      title: "Choose scope", question: "Include offline mode?", context: "Scope changed.", recommended: "include", options: [] };
    await logs.append("project-p1", [decision]);
    const first = await setup({}, { logs });
    expect(first.project().unseen).toContain("decisions");
    first.engine.send({ type: "look", project: "p1", view: "changes" });
    expect(first.project().unseen).toContain("decisions");
    first.engine.send({ type: "look", project: "p1", view: "decisions" });
    expect(first.project().unseen).not.toContain("decisions");
    await first.engine.stop();
    const reopened = await setup({}, { logs });
    expect(reopened.project().unseen).not.toContain("decisions");
    await reopened.engine.stop();
    await logs.append("project-p1", [{ ...decision, id: "d2", at: 200 }]);
    const updated = await setup({}, { logs });
    expect(updated.project().unseen).toContain("decisions");
    await updated.engine.stop();
  });

  it("opens the desktop workspace and publishes a ready provider while another CLI is still checking", async () => {
    const fast = scriptedProvider({ id: "claude", turn: () => [] });
    const slow = scriptedProvider({ id: "codex", turn: () => [] });
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    const detect = slow.detect;
    slow.detect = async () => { await pending; return detect(); };
    const engine = await createSoloEngine({ providers: [slow, fast], logs: memoryLogs(), clock: manualClock(), backgroundProviderCheck: true });
    expect(engine.snapshot().providers.map(p => p.id)).toEqual(["claude"]);
    finish();
    await engine.recheck();
    expect(engine.snapshot().providers.map(p => p.id)).toEqual(["codex", "claude"]);
    await engine.stop();
  });

  it("starts with nothing, and says that no script stands in for the agents", async () => {
    const { engine } = await setup();
    const ws = engine.snapshot();
    expect(ws.missions).toEqual([]);
    expect(ws.scripted).toBe(false);
    expect(ws.demo).toBe(false);
    expect(ws.providers.map((p) => p.status)).toEqual(["ready"]);
    expect(ws.templates.length).toBeGreaterThan(3);
  });

  it("creates a project with its team, where only the Project Lead is said to be waiting", async () => {
    const { engine, project, logs, settled } = await setup();
    engine.send(create);
    await settled();
    expect(engine.snapshot().open).toBe("p1");
    expect(project().phase).toBe("ready");
    expect(project().events).toEqual([]); // the agent has said nothing yet, so nothing is put in its mouth
    expect(project().team.map((r) => [r.id === "orchestrator", r.status, r.task])).toEqual([[true, "waiting", "Waiting to hear what you want"], [false, "idle", "Not running yet"]]);
    expect(kinds(logs)).toEqual(["created"]);
    engine.send(create); // arriving twice makes one project
    expect(engine.snapshot().missions).toHaveLength(1);
  });

  it("turns away a project without a usable id or folder", async () => {
    const { engine } = await setup();
    expect(() => engine.send({ ...create, id: "../x" } as Command)).toThrow();
    expect(() => engine.send({ ...create, folder: "relative/path" } as Command)).toThrow();
    expect(engine.snapshot().missions).toEqual([]);
  });

  it("hands what the owner says to the Project Lead and shows the answer", async () => {
    const { engine, project, lead, provider, logs, settled } = await setup();
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "  What is this project?  " });
    await settled();
    expect(project().events.map((e) => [e.kind, e.from, e.body])).toEqual([["you", "You", "What is this project?"], ["reply", "Project Lead", "You said: What is this project?"]]);
    expect(project().events[1].id).toBe("msg-m1");
    expect(lead()).toMatchObject({ status: "waiting", task: "Waiting for you", turns: 1, used: { tokens: 1120, costUsd: null } });
    expect(kinds(logs)).toEqual(["created", "owner-said", "session-started", "agent-said", "turn-finished"]);
    const spec = provider.sessions[0].spec;
    // A new project asks before anything beyond its own folder, as Claude Code and Codex do out of the box.
    expect(spec).toMatchObject({ folder: "/Users/me/Code/field-notes", title: "Project Lead", permission: "ask", resume: undefined });
    expect(project().permission).toBe("ask");
    expect(spec.instructions).toContain("You can read and change files in the project");
    expect(spec.instructions).toContain("None of them is running yet");
  });

  it("applies the latest team speed to a queued turn and restores it for another project after restart", async () => {
    let play: () => boolean = () => false;
    const { engine, logs, provider, settled } = await setup({ hold: next => { play = next; } });
    provider.models[0].supportsFastMode = true;
    const mission = { ...create, team: [{ ...T("orchestrator"), model: "script-1" }] };
    engine.send(mission);
    engine.send({ type: "team-speed", speed: "fast" });
    engine.send({ type: "say", project: "p1", text: "First" });
    await settled();
    engine.send({ type: "say", project: "p1", text: "Queued" });
    engine.send({ type: "team-speed", speed: "standard" });
    expect(provider.sessions[0]).toMatchObject({ spec: { speed: "fast" }, closed: false, interrupted: 0 });
    while (play()) { /* finish the active turn */ }
    await settled();
    expect(provider.sessions[1]).toMatchObject({ spec: { speed: "standard", resume: "script-session-1" }, heard: ["Queued"] });
    while (play()) { /* finish the queued turn */ }
    await engine.stop();

    const next = await setup({}, { logs });
    next.provider.models[0].supportsFastMode = true;
    next.engine.send({ ...mission, id: "p2", folder: "/Users/me/Code/other" });
    next.engine.send({ type: "say", project: "p2", text: "Another project" });
    await next.settled();
    expect(next.provider.sessions[0].spec.speed).toBe("standard");
    next.engine.send({ type: "team-speed", speed: "provider" });
    next.engine.send({ type: "say", project: "p2", text: "Use provider defaults" });
    await next.settled();
    expect(next.provider.sessions[1].spec.speed).toBeUndefined();
    await next.engine.stop();
  });

  it("starts the next message's session at the level the owner sets, and says the change in the conversation", async () => {
    const { engine, project, provider, logs, settled } = await setup();
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "One" });
    await settled();
    engine.send({ type: "set-permission", project: "p1", level: "ask" }); // what it already is: nothing happens
    expect(kinds(logs).filter((k) => k === "permission-set")).toHaveLength(0);
    engine.send({ type: "set-permission", project: "p1", level: "read" });
    expect(project().permission).toBe("read");
    expect(project().events.at(-1)).toMatchObject({ kind: "update", from: "You", body: "Permissions set to Read only." });
    expect(provider.sessions[0].closed).toBe(true); // the session at the old level is closed
    engine.send({ type: "say", project: "p1", text: "Two" });
    await settled();
    expect(provider.sessions).toHaveLength(2);
    expect(provider.sessions[1].spec).toMatchObject({ permission: "read", resume: "script-session-1" }); // same conversation, new level
    expect(provider.sessions[1].spec.instructions).toContain("You cannot change a file");
    engine.send({ type: "set-permission", project: "p1", level: "full" });
    engine.send({ type: "say", project: "p1", text: "Three" });
    await settled();
    expect(provider.sessions[2].spec.permission).toBe("full");
    engine.send({ type: "set-permission", project: "nope", level: "full" }); // no such project
  });

  it("asks the owner what the tool asks, waits for the answer, and hands it back", async () => {
    let play: () => boolean = () => false;
    const asks: AgentEvent[] = [
      { type: "permission-asked", request: "r1", tool: "Bash", what: "npm test", why: "Run the tests", canRemember: true },
      ...answer("All 12 tests pass."),
    ];
    const { engine, project, lead, provider, logs } = await setup({ hold: (p) => { play = p; }, turn: () => asks });
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "Run the tests" });
    play(); play(); // started, then the question
    expect(project().events.at(-1)).toMatchObject({ kind: "approval", from: "Project Lead", approval: { request: "r1", tool: "Bash", what: "npm test", why: "Run the tests", canRemember: true, state: "waiting" } });
    expect(project().meta.needsYou).toBe(1);
    expect(lead()).toMatchObject({ status: "working", task: "Waiting for you" });
    expect(lead().terminal.at(-1)).toEqual({ t: "warn", s: "  ⎿ asks: Bash npm test" });

    engine.send({ type: "answer-permission", project: "p1", request: "nope", allow: true }); // never asked
    expect(provider.sessions[0].answers).toEqual([]);
    engine.send({ type: "answer-permission", project: "p1", request: "r1", allow: true, remember: true });
    expect(provider.sessions[0].answers).toEqual([{ request: "r1", allow: true, remember: true }]);
    expect(project().events.at(-1)?.approval?.state).toBe("allowed-always");
    expect(project().meta.needsYou).toBe(0);
    expect(lead().task).toBe("Working");
    engine.send({ type: "answer-permission", project: "p1", request: "r1", allow: false }); // answered once only
    expect(provider.sessions[0].answers).toHaveLength(1);
    while (play()) { /* the rest of the turn */ }
    expect(kinds(logs)).toEqual(["created", "owner-said", "session-started", "permission-asked", "permission-answered", "agent-said", "turn-finished"]);
  });

  it("routes a reused provider ID to its current question and omits private answers from saved history", async () => {
    let play = () => false;
    const questions = [{ prompt: "Private label?", options: [], multiple: false, other: true, secret: true }];
    const { engine, project, provider, logs, settled } = await setup({
      hold: p => { play = p; },
      turn: () => [{ type: "permission-asked", request: "1", tool: "Codex", what: "", questions }, ...answer("Received")],
    });
    engine.send(create);
    for (const text of ["First", "Second"]) {
      engine.send({ type: "say", project: "p1", text });
      while (play() && !project().events.some(e => e.approval?.state === "waiting")) { /* play until the question */ }
      const current = project().events.find(e => e.approval?.state === "waiting")!.approval!;
      if (text === "Second") {
        expect(current.request).not.toBe("1");
        engine.send({ type: "answer-permission", project: "p1", request: "1", allow: false });
      }
      engine.send({ type: "answer-permission", project: "p1", request: current.request, allow: true, answers: [[]] });
      expect(project().meta.needsYou).toBe(1);
      engine.send({ type: "answer-permission", project: "p1", request: current.request, allow: true, answers: [["test-private-value"]] });
      expect(provider.sessions[0].answers.at(-1)).toMatchObject({ request: "1", allow: true });
      expect(project().meta.needsYou).toBe(0);
      while (play()) { /* finish this turn */ }
    }
    await settled();
    expect(provider.sessions[0].answers).toHaveLength(2);
    expect(JSON.stringify([...logs.kept.values()])).not.toContain("test-private-value");
  });

  it("marks a question the turn ended without as no longer asked, and a no as no", async () => {
    let play: () => boolean = () => false;
    let n = 0;
    const { engine, project, provider } = await setup({
      hold: (p) => { play = p; },
      turn: () => [{ type: "permission-asked", request: `r${++n}`, tool: "WebFetch", what: "https://example.com", canRemember: false }, ...answer("Done.", `m${n}`)],
    });
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "One" });
    play(); play();
    engine.send({ type: "answer-permission", project: "p1", request: "r1", allow: false, remember: true });
    // A no is never remembered, and a question that cannot be remembered is answered for this time only.
    expect(provider.sessions[0].answers).toEqual([{ request: "r1", allow: false, remember: false }]);
    expect(project().events.find((e) => e.approval)?.approval?.state).toBe("denied");
    while (play()) { /* the rest */ }
    engine.send({ type: "say", project: "p1", text: "Two" });
    play();
    expect(project().meta.needsYou).toBe(1);
    while (play()) { /* the turn ends with the question unanswered */ }
    expect(project().events.filter((e) => e.approval).map((e) => e.approval!.state)).toEqual(["denied", "expired"]);
    expect(project().meta.needsYou).toBe(0);
    engine.send({ type: "answer-permission", project: "p1", request: "r2", allow: true });
    expect(provider.sessions[0].answers).toHaveLength(1);
  });

  it("shows an answer while it is being written, as the same entry it becomes", async () => {
    let play: () => boolean = () => false;
    const { engine, project, lead, clock } = await setup({ hold: (p) => { play = p; } });
    engine.send(create);
    let told = 0;
    engine.subscribe(() => told++);
    engine.send({ type: "say", project: "p1", text: "Hello" });
    expect(lead()).toMatchObject({ status: "working", task: "Starting" });
    play(); // started
    expect(lead().task).toBe("Working");
    const before = told;
    play(); // writing
    expect(told).toBe(before); // a word being written is not shown at once
    clock.tick(60);
    expect(told).toBe(before + 1);
    expect(project().events.at(-1)).toMatchObject({ id: "msg-m1", kind: "reply", body: "You " });
    expect(lead().task).toBe("Writing");
    play(); // said
    expect(project().events.filter((e) => e.id === "msg-m1")).toHaveLength(1);
    expect(project().events.at(-1)!.body).toBe("You said: Hello");
    play(); // turn finished
    expect(lead().status).toBe("waiting");
  });

  it("shows what the Project Lead is reading, and keeps it in its terminal", async () => {
    let play: () => boolean = () => false;
    const { engine, lead } = await setup({
      hold: (p) => { play = p; },
      turn: () => [{ type: "tool-started", call: "c1", tool: "Read", what: "README.md" }, { type: "tool-finished", call: "c1", ok: true }, ...answer("It is a notes app.")],
    });
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "What is this?" });
    play(); play(); // started, tool started
    expect(lead().task).toBe("Reading README.md");
    expect(lead().terminal.at(-1)).toEqual({ t: "tool", s: "  ⎿ Read README.md …" });
    while (play()) { /* to the end */ }
    expect(lead().terminal.map((l) => l.s)).toEqual(["> What is this?", "Opus 5.5 · asks for approval · your subscription", "  ⎿ Read README.md", "It is a notes app.", "— done · 1.1k tokens —"]);
  });

  it("expires an unanswered reviewer prompt once across restarts", async () => {
    const first = await setup();
    first.engine.send(create);
    await first.engine.stop();
    await first.logs.append("project-p1", [{ type: "permission-asked", at: first.clock.now(), role: "lead",
      request: "old-review", tool: "Command", what: "submit review", canRemember: false }]);
    for (let launch = 0; launch < 2; launch++) {
      const reopened = await setup({}, { logs: first.logs });
      expect(reopened.project().events.find(e => e.approval)?.approval?.state).toBe("expired");
      expect(reopened.project().meta.needsYou).toBe(0);
      await reopened.engine.stop();
    }
    expect(kinds(first.logs).filter(kind => kind === "request-expired")).toHaveLength(1);
  });

  it("keeps the conversation across a restart and carries the same session on", async () => {
    const first = await setup();
    first.engine.send(create);
    first.engine.send({ type: "say", project: "p1", text: "Remember the word heron." });
    await first.engine.stop();

    const second = await setup({}, { logs: first.logs });
    expect(second.project().events.map((e) => e.body)).toEqual(["Remember the word heron.", "You said: Remember the word heron."]);
    expect(second.engine.snapshot().open).toBe("p1");
    second.engine.send({ type: "say", project: "p1", text: "Which word?" });
    await second.settled();
    expect(second.provider.sessions[0].spec.resume).toBe("script-session-1");
    expect(second.lead().turns).toBe(2);
    expect(kinds(second.logs).filter((k) => k === "session-started")).toHaveLength(1); // the same session is not written down twice
  });

  it("takes what is said during an answer next, in the same session", async () => {
    let play: () => boolean = () => false;
    const { engine, project, provider } = await setup({ hold: (p) => { play = p; } });
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "One" });
    engine.send({ type: "say", project: "p1", text: "Two" });
    expect(provider.sessions[0].heard).toEqual(["One"]);
    while (play()) { /* the first answer */ }
    expect(provider.sessions[0].heard).toEqual(["One", "Two"]);
    while (play()) { /* the second */ }
    expect(provider.sessions).toHaveLength(1);
    expect(project().events.map((e) => e.body)).toEqual(["One", "Two", "You said: One", "You said: Two"]);
  });

  it("stops an answer when asked, and drops what was waiting behind it", async () => {
    let play: () => boolean = () => false;
    const { engine, project, lead, provider } = await setup({ hold: (p) => { play = p; } });
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "One" });
    engine.send({ type: "say", project: "p1", text: "Two" });
    play();
    engine.send({ type: "agent-pause", project: "p1", roleId: "orchestrator" });
    expect(provider.sessions[0].interrupted).toBe(1);
    expect(provider.sessions[0].heard).toEqual(["One"]);
    expect(lead().status).toBe("waiting");
    expect(project().events.at(-1)).toMatchObject({ kind: "update", body: "Stopped before it finished." });
  });

  it("keeps what was written when an answer is stopped part-way", async () => {
    let play: () => boolean = () => false;
    const first = await setup({ hold: (p) => { play = p; } });
    first.engine.send(create);
    first.engine.send({ type: "say", project: "p1", text: "Tell me everything" });
    play(); play(); // started, the first words
    first.engine.send({ type: "agent-pause", project: "p1", roleId: "orchestrator" });
    expect(first.project().events.map((e) => [e.kind, e.body])).toEqual([["you", "Tell me everything"], ["reply", "You "], ["update", "Stopped before it finished."]]);
    await first.engine.stop();
    const second = await setup({}, { logs: first.logs });
    expect(second.project().events.map((e) => e.body)).toEqual(["Tell me everything", "You ", "Stopped before it finished."]);
  });

  it("pausing the team stops the answer; saying something resumes it", async () => {
    let play: () => boolean = () => false;
    const { engine, project, provider } = await setup({ hold: (p) => { play = p; } });
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "One" });
    expect(project().hasRunningAgents).toBe(true);
    play();
    engine.send({ type: "pause-team", project: "p1", paused: true });
    engine.send({ type: "pause-team", project: "p1", paused: true });
    expect(project().paused).toBe(true);
    expect(provider.sessions[0].interrupted).toBe(1);
    expect(project().events.filter(e => e.kind === "team-stop").map(e => e.body)).toEqual(["You interrupted the team."]);
    expect(project().hasRunningAgents).toBe(false);
    engine.send({ type: "say", project: "p1", text: "Two" });
    expect(project().paused).toBe(false);
  });

  it("says why when the tool is not signed in, and starts nothing", async () => {
    const { engine, project, lead, provider, settled } = await setup({ status: { name: "Claude Code", status: "signed-out", signedIn: false, fix: "claude auth login" } });
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "Hello" });
    await settled();
    expect(provider.sessions).toHaveLength(0);
    expect(project().events.at(-1)).toMatchObject({ kind: "guard", title: "The Project Lead could not answer", body: "Claude Code isn't signed in. Run `claude auth login` in a terminal, then send your message again." });
    expect(lead()).toMatchObject({ status: "blocked", task: "Could not answer" });
  });

  it("looks again before saying no, so a tool that was put right just works", async () => {
    const provider = scriptedProvider({ turn: (text) => answer(`You said: ${text}`) });
    let signedIn = false;
    const detect = provider.detect;
    provider.detect = async () => ({ ...(await detect()), ...(signedIn ? {} : { status: "signed-out" as const, signedIn: false }) });
    const { engine, project, settled } = await setup({}, { providers: [provider] });
    engine.send(create);
    signedIn = true; // the owner signed in, in their terminal
    engine.send({ type: "say", project: "p1", text: "Hello" });
    await settled();
    expect(project().events.at(-1)!.body).toBe("You said: Hello");
    expect(engine.snapshot().providers[0].status).toBe("ready");
  });

  it("runs the Project Lead on whichever tool its model belongs to, and retells the conversation when it moves", async () => {
    let turns = 0;
    const claude = scriptedProvider({ turn: (text) => answer(`Claude: ${text}`, `c${++turns}`) });
    const codex = scriptedProvider({
      id: "codex", capabilities: ["resume", "interrupt", "commands"],
      models: [{ id: "gpt-x", name: "GPT X", provider: "codex", note: "", reasoning: ["Low", "Extra high"], defaultReasoning: "Low" }],
      turn: (text) => [{ type: "tool-started", call: "k1", tool: "Command", what: "rg --files" }, { type: "tool-finished", call: "k1", ok: true }, ...answer(`Codex: ${text.split("\n").at(-1)}`, `x${++turns}`)],
    });
    const { engine, project, lead, logs, settled } = await setup({}, { providers: [claude, codex] });
    expect(engine.snapshot().models.map((m) => m.id)).toEqual(["script-1", "gpt-x"]);
    engine.send(create);
    engine.send({ type: "set-permission", project: "p1", level: "read" });
    engine.send({ type: "say", project: "p1", text: "One" });
    await settled();
    expect(claude.sessions[0].spec.instructions).toContain("You cannot read outside the project.");

    engine.send({ type: "upsert-role", project: "p1", role: { ...lead(), provider: "codex", model: "gpt-x", reasoning: "Extra high" } });
    engine.send({ type: "say", project: "p1", text: "Two" });
    await settled();
    const spec = codex.sessions[0].spec;
    // Codex never gets Claude Code's session: it is told the conversation so far instead.
    expect(spec).toMatchObject({ model: "gpt-x", effort: "Extra high", resume: undefined });
    expect(spec.instructions).toContain("with commands that only read");
    expect(codex.sessions[0].heard[0]).toContain("Owner: One\n\nYou: Claude: One");
    expect(codex.sessions[0].heard[0]).toMatch(/The owner now says:\n\nTwo$/);
    expect(project().events.at(-1)?.body).toBe("Codex: Two");
    expect(lead().terminal.map((l) => l.s)).toContain("  ⎿ Command rg --files");
    expect((logs.kept.get("project-p1") ?? []).filter((f) => (f as { type: string }).type === "session-started").map((f) => (f as { provider?: string }).provider)).toEqual(["claude", "codex"]);

    // Back on Claude Code, its own session is the one it carries on.
    engine.send({ type: "upsert-role", project: "p1", role: { ...lead(), provider: "claude", model: "script-1" } });
    engine.send({ type: "say", project: "p1", text: "Three" });
    await settled();
    expect(claude.sessions[1].spec.resume).toBeUndefined(); // the last session was Codex's
    expect(claude.sessions[1].heard[0]).toContain("You: Codex: Two");
  });

  it("starts a new session that carries the conversation on when the Project Lead's model changes", async () => {
    const { engine, lead, provider, settled } = await setup();
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "One" });
    engine.send({ type: "upsert-role", project: "p1", role: { ...lead(), model: "script-2" } });
    expect(provider.sessions[0].closed).toBe(true);
    engine.send({ type: "say", project: "p1", text: "Two" });
    await settled();
    expect(provider.sessions).toHaveLength(2);
    expect(provider.sessions[1].spec).toMatchObject({ model: "script-2", resume: "script-session-1" });
  });

  it("does not let a member's part of the team be edited, or a second Project Lead be added", async () => {
    const { engine, project, lead } = await setup();
    engine.send(create);
    engine.send({ type: "upsert-role", project: "p1", role: { ...lead(), kind: "implementor" } });
    engine.send({ type: "add-role", project: "p1", template: T("orchestrator") });
    engine.send({ type: "remove-role", project: "p1", roleId: "orchestrator" });
    expect(project().team.map((r) => r.kind)).toEqual(["orchestrator", "lead"]);
    engine.send({ type: "add-role", project: "p1", template: T("qa") });
    expect(project().team.map((r) => r.title)).toEqual(["Project Lead", "Architect", "QA Specialist"]);
    expect(project().team[2]).toMatchObject({ status: "idle", task: "Not running yet", authority: "read" });
  });

  it("says so, once, when the app was closed before an answer came", async () => {
    let play: () => boolean = () => false;
    const first = await setup({ hold: (p) => { play = p; } });
    first.engine.send(create);
    first.engine.send({ type: "say", project: "p1", text: "Hello" });
    play();
    await first.engine.stop();

    const second = await setup({}, { logs: first.logs });
    expect(second.project().events.at(-1)).toMatchObject({ kind: "guard", body: "Shiproom was closed before this was answered. Send it again to carry on." });
    await second.engine.stop();
    const third = await setup({}, { logs: first.logs });
    expect(third.project().events.filter((e) => e.kind === "guard")).toHaveLength(1);
  });

  it("retells the conversation to a new session when the tool no longer has the old one", async () => {
    const first = await setup();
    first.engine.send(create);
    first.engine.send({ type: "say", project: "p1", text: "Remember the word heron." });
    await first.engine.stop();

    // A tool that has forgotten every session: asked to carry one on, it stops without starting.
    const heard: { spec: SessionSpec; text: string }[] = [];
    const forgetful: AgentProvider = {
      ...scriptedProvider({ turn: () => [] }),
      start(spec, report) {
        return {
          send(text) {
            heard.push({ spec, text });
            if (spec.resume) return report({ type: "closed", clean: false, why: "No conversation found" });
            report({ type: "started", session: "new-1", model: spec.model, paidBy: "subscription" });
            for (const e of answer("Heron.", "m9")) report(e);
          },
          interrupt() {}, answer() {}, close() { report({ type: "closed", clean: true }); },
        };
      },
    };
    const second = await setup({}, { logs: first.logs, providers: [forgetful] });
    second.engine.send({ type: "say", project: "p1", text: "Which word?" });
    await second.settled();
    expect(heard.map((h) => !!h.spec.resume)).toEqual([true, false]);
    expect(heard[1].text).toContain("Owner: Remember the word heron.");
    expect(heard[1].text).toContain("You: You said: Remember the word heron.");
    expect(heard[1].text.endsWith("Which word?")).toBe(true);
    expect(second.project().events.at(-1)!.body).toBe("Heron.");
    expect(second.project().events.some((e) => e.kind === "guard")).toBe(false);
  });

  it("says the answer failed when the tool stops in the middle of it", async () => {
    const broken: AgentProvider = {
      ...scriptedProvider({ turn: () => [] }),
      start: (spec, report) => ({
        send() { report({ type: "started", session: "s1", model: spec.model, paidBy: "subscription" }); report({ type: "closed", clean: false, why: "It crashed." }); },
        interrupt() {}, answer() {}, close() {},
      }),
    };
    const { engine, project, lead, settled } = await setup({}, { providers: [broken] });
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "Hello" });
    await settled();
    expect(project().events.at(-1)).toMatchObject({ kind: "guard", body: "It crashed." });
    expect(lead().status).toBe("blocked");
  });

  it("closes a tool nobody has talked to for a while, and carries on from it later", async () => {
    const { engine, provider, clock, settled } = await setup();
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "One" });
    clock.tick(9 * 60_000);
    expect(provider.sessions[0].closed).toBe(false);
    clock.tick(2 * 60_000);
    expect(provider.sessions[0].closed).toBe(true);
    engine.send({ type: "say", project: "p1", text: "Two" });
    await settled();
    expect(provider.sessions[1].spec.resume).toBe("script-session-1");
  });

  it("forgets a removed project's log and leaves the others", async () => {
    const { engine, logs } = await setup();
    engine.send(create);
    engine.send({ ...create, id: "p2", name: "Second" } as Command);
    engine.send({ type: "remove-mission", id: "p1" });
    await engine.stop();
    expect([...logs.kept.keys()].sort()).toEqual(["project-p2", "workspace"]);
    expect(engine.snapshot().missions.map((m) => m.meta.id)).toEqual(["p2"]);
    expect(engine.snapshot().open).toBe("p2");
  });

  it("changes nothing for what it does not do, and hands out the same workspace until something changes", async () => {
    const { engine } = await setup();
    engine.send(create);
    const before = engine.snapshot();
    engine.send({ type: "approve-plan", project: "p1" });
    engine.send({ type: "decide", project: "p1", id: "d1", option: "a" });
    engine.send({ type: "say", project: "nowhere", text: "Hello" });
    engine.send({ type: "say", project: "p1", text: "   " });
    engine.send({ type: "look", project: "p1", view: "plan" });
    expect(engine.snapshot()).toBe(before);
  });

  it("keeps the settings that belong to no project", async () => {
    const first = await setup();
    first.engine.send({ type: "autonomy", what: "Change architecture", rule: "free" });
    first.engine.send({ type: "autonomy", what: "Not a rule", rule: "free" });
    first.engine.send({ type: "remove-template", id: "qa" });
    await first.engine.stop();
    const second = await setup({}, { logs: first.logs });
    expect(second.engine.snapshot().autonomy["Change architecture"]).toBe("free");
    expect(Object.keys(second.engine.snapshot().autonomy)).not.toContain("Not a rule");
    expect(second.engine.snapshot().templates.some((t) => t.id === "qa")).toBe(false);
  });

  it("leaves out what it cannot read in a log, and says so", async () => {
    const logs = memoryLogs();
    logs.kept.set("project-p1", [
      { type: "created", at: 1, id: "p1", name: "Field Notes", repo: "~/n", folder: "/n", fresh: false, team: [{ id: "orchestrator", name: "", title: "Project Lead", kind: "orchestrator", focus: "", provider: "claude", model: "m", trigger: "", rules: [], checks: [] }] },
      { type: "owner-said", at: 2, id: "y1", text: 7 }, // not a fact: the text is a number
      { type: "from-a-later-version", at: 3 },
      { type: "owner-said", at: 4, id: "y2", text: "Hello" },
      { type: "turn-finished", at: 5, role: "orchestrator", usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: null, interrupted: false },
    ]);
    logs.kept.set("project-p9", [{ type: "owner-said", at: 1, id: "y", text: "No beginning" }]);
    const { project, engine, errors } = await setup({}, { logs });
    expect(project().events.map((e) => e.body)).toEqual(["Hello"]);
    expect(engine.snapshot().missions).toHaveLength(1);
    expect(errors).toEqual([
      '2 entries of the log "project-p1" were not facts this version knows and were left out.',
      'The log "project-p9" does not describe a project and was left alone.',
    ]);
  });

  it("tells the owner when the conversation cannot be saved", async () => {
    const { engine, logs, settled, errors } = await setup();
    logs.failing = true;
    engine.send(create);
    await settled();
    expect(engine.snapshot().notice?.text).toContain("couldn't save");
    expect(errors.length).toBeGreaterThan(0);
  });

  it("shows how much of the plan's window is used, as the tool reports it", async () => {
    const { engine, clock, settled } = await setup({ turn: () => [{ type: "usage-window", used: 0.42, resetsAt: clock0 + 3 * 3_600_000, limited: false }, ...answer("Ok")] });
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "Hello" });
    await settled();
    expect(engine.snapshot().providers[0]).toMatchObject({ usage: 0.42, windowResets: "resets 13:00" });
    expect(clock.now()).toBe(clock0);
  });

  // A real tool ends a moment after it is asked to, and says so only then. Until it does, the engine must not
  // hand it anything: a message given to it would be lost with it.
  function lateClosing(script: Partial<ScriptedOptions> = {}) {
    let turns = 0;
    const provider = scriptedProvider({ turn: (text) => answer(`You said: ${text}`, `m${++turns}`), ...script });
    const ends: (() => void)[] = [];
    const start = provider.start;
    provider.start = (spec, report) => {
      let closing = false;
      const session = start(spec, (event) => { if (event.type === "closed" && !closing) report(event); else if (event.type === "closed") ends.push(() => report(event)); else report(event); });
      return { ...session, close() { closing = true; session.close(); } };
    };
    return { provider, exit: () => { for (const end of ends.splice(0)) end(); } };
  }

  it("never hands a message to a tool it has asked to close (it closes later than asked)", async () => {
    const { provider, exit } = lateClosing();
    const { engine, clock, project, settled } = await setup({}, { providers: [provider] });
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "One" });
    await settled();
    clock.tick(11 * 60_000); // left alone: the engine closes the tool, which has not ended yet
    engine.send({ type: "say", project: "p1", text: "Two" });
    await settled();
    exit();
    await settled();
    expect(provider.sessions).toHaveLength(2);
    expect(provider.sessions[1].heard).toEqual(["Two"]);
    expect(project().events.at(-1)!.body).toBe("You said: Two");
    expect(project().events.some((e) => e.kind === "guard")).toBe(false);
  });

  it("answers what was waiting after an account switch during an answer, in a new session", async () => {
    let play: () => boolean = () => false;
    const { provider, exit } = lateClosing({ hold: (p) => { play = p; } });
    let who = "first@example.com";
    const detect = provider.detect;
    provider.detect = async () => ({ ...(await detect()), who });
    const { engine, clock, project, settled } = await setup({}, { providers: [provider] });
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "One" });
    await settled();
    engine.send({ type: "say", project: "p1", text: "Two" }); // waits behind "One"
    who = "second@example.com";
    clock.tick(5000);
    await engine.recheck();
    while (play()) { /* "One" is answered */ }
    await settled();
    while (play()) { /* "Two", in the new session */ }
    exit();
    await settled();
    expect(provider.sessions.map((s) => s.heard)).toEqual([["One"], ["Two"]]);
    expect(project().events.map((e) => e.body)).toEqual(["One", "Two", "You said: One", "You said: Two"]);
  });

  it("starts a new session when the Project Lead's rules change, so it answers by the new ones", async () => {
    const { engine, provider, lead, settled } = await setup();
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "One" });
    await settled();
    engine.send({ type: "upsert-role", project: "p1", role: { ...lead(), rules: [...lead().rules, "Answer in one line."] } });
    engine.send({ type: "say", project: "p1", text: "Two" });
    await settled();
    expect(provider.sessions).toHaveLength(2);
    expect(provider.sessions[1].spec.instructions).toContain("Answer in one line.");
    expect(provider.sessions[1].spec.resume).toBe("script-session-1");
  });

  it("closes a tool that does not stop when asked, so the project is not held", async () => {
    let play: () => boolean = () => false;
    const provider = scriptedProvider({ turn: () => answer("A long answer"), hold: (p) => { play = p; } });
    provider.start = ((start) => (spec, report) => { const s = start(spec, report); return { ...s, interrupt() { /* ignored */ } }; })(provider.start);
    const { engine, clock, project, lead, settled } = await setup({}, { providers: [provider] });
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "Hello" });
    play();
    engine.send({ type: "agent-pause", project: "p1", roleId: "orchestrator" });
    expect(lead().status).toBe("working");
    clock.tick(10_000);
    await settled();
    expect(provider.sessions[0].closed).toBe(true);
    expect(lead().status).toBe("waiting");
    expect(project().events.at(-1)).toMatchObject({ kind: "update", body: "Stopped before it finished." });
  });

  it("says a waiting message was cut off too, when the app closed while it waited", async () => {
    let play: () => boolean = () => false;
    const first = await setup({ hold: (p) => { play = p; } });
    first.engine.send(create);
    first.engine.send({ type: "say", project: "p1", text: "One" });
    first.engine.send({ type: "say", project: "p1", text: "Two" });
    while (first.provider.sessions[0].heard.length < 2 && play()) { /* "One" is answered, and "Two" is handed over */ }
    await first.engine.stop();
    const second = await setup({}, { logs: first.logs });
    expect(second.project().events.at(-1)).toMatchObject({ kind: "guard" });
  });

  it("notices a tool installed or signed in while the app is open, when asked to look again", async () => {
    const provider = scriptedProvider({ turn: () => answer("Ok") });
    let status: "missing" | "signed-out" | "ready" = "missing";
    const detect = provider.detect;
    let looks = 0;
    provider.detect = async () => { looks++; return { ...(await detect()), status, signedIn: status === "ready" }; };
    const { engine, clock, settled } = await setup({}, { providers: [provider] });
    expect(engine.snapshot().providers[0].status).toBe("missing");
    status = "signed-out"; // installed, in a terminal
    clock.tick(5000);
    await engine.recheck();
    expect(engine.snapshot().providers[0].status).toBe("signed-out");
    status = "ready"; // signed in
    await engine.recheck(); // too soon after the last look: nothing is run
    expect(looks).toBe(2);
    clock.tick(5000);
    await Promise.all([engine.recheck(), engine.recheck()]); // two at once are one look
    await settled();
    expect(looks).toBe(3);
    expect(engine.snapshot().providers[0].status).toBe("ready");
  });

  it("starts the tool again, signed in as it is now, after the owner switches accounts", async () => {
    const provider = scriptedProvider({ turn: (text) => [{ type: "usage-window", used: 0.9, resetsAt: null, limited: false }, ...answer(`You said: ${text}`, `m-${text}`)] });
    let who = "first@example.com";
    const detect = provider.detect;
    provider.detect = async () => ({ ...(await detect()), who });
    const { engine, clock, project, settled } = await setup({}, { providers: [provider] });
    engine.send(create);
    engine.send({ type: "say", project: "p1", text: "One" });
    await settled();
    expect(provider.sessions).toHaveLength(1);
    expect(engine.snapshot().providers[0].usage).toBe(0.9);

    who = "second@example.com"; // signed out and in again, in a terminal
    clock.tick(5000);
    await engine.recheck();
    await settled();
    expect(provider.sessions[0].closed).toBe(true);
    // The old account's window is not shown as the new one's.
    expect(engine.snapshot().providers[0]).toMatchObject({ who: "second@example.com", usage: 0 });

    engine.send({ type: "say", project: "p1", text: "Two" });
    await settled();
    expect(provider.sessions).toHaveLength(2);
    expect(provider.sessions[1].spec.resume).toBe("script-session-1"); // the conversation carries on
    expect(project().events.at(-1)!.body).toBe("You said: Two");
  });
});

describe("the engine with a team engine", () => {
  it("runs each member where the team engine says, serves it its tools, and tells the Project Lead what happened first", async () => {
    const logs = memoryLogs();
    const clock = manualClock();
    const calls: { url: string; handler: (name: string, input: unknown) => Promise<{ text: string; error?: boolean }> }[] = [];
    const tools = { async open(_t: unknown, handler: (name: string, input: unknown) => Promise<{ text: string; error?: boolean }>) { const url = `test://${calls.length}`; calls.push({ url, handler }); return { url, close() {} }; }, async stop() {} };
    let crew: Crew | null = null;
    const heard: string[] = [];
    const conductor: Conductor = {
      tools: (_p, m) => (m.kind === "reviewer" ? ["report_review"] : []),
      async called(c, member, call) { heard.push(`${member}:${call.name}`); c.record({ type: "told", at: c.now(), role: "orchestrator", text: "noted" }); return { text: "Recorded." }; },
      ended(_c, member, how) { heard.push(`${member} ${how}`); },
      command(c, cmd) { crew = c; heard.push(cmd.type); return true; },
      news: () => "Since you last heard from Shiproom:\n- 1.1 was merged.",
      resume: () => {},
      removed: async () => {},
    };
    let hold = false;
    const provider = scriptedProvider({ hold: play => { if (!hold) while (play()) { /* finish this turn */ } }, turn: (text) => answer(`Heard: ${text.split("\n")[0]}`) });
    const engine = await createSoloEngine({ providers: [provider], logs, clock, id: () => "x", team: { conductor, tools } });
    engine.send({ ...create, team: [T("orchestrator"), { ...T("qa"), provider: "claude", model: "script-1" }] } as Command);
    provider.models[0].supportsFastMode = true;
    engine.send({ type: "team-speed", speed: "fast" });
    expect(engine.snapshot().teamSpeed).toBe("fast");
    engine.send({ type: "provider-mode", provider: "claude", mode: "on" });
    expect(engine.snapshot().runsTeam).toBe(true);
    const qa = engine.snapshot().missions[0].team.find((r) => r.kind === "reviewer")!;

    engine.send({ type: "say", project: "p1", text: "How is it going?" });
    await new Promise<void>((r) => macrotask(r));
    expect(provider.sessions[0].spec.codeMode).toBe("on");
    expect(provider.sessions[0].spec.permission).toBe("read"); // the Project Lead only reads while a team runs
    expect(provider.sessions[0].heard[0]).toBe("Briefing message ID: you-x\n\nSince you last heard from Shiproom:\n- 1.1 was merged.\n\nThe owner says:\n\nHow is it going?");

    engine.send({ type: "approve-plan", project: "p1" }); // the team engine's to carry out
    expect(heard).toContain("approve-plan");
    crew!.tell(qa.id, "Review task 1.1", "/tmp/trees/p1/1.1");
    await new Promise<void>((r) => macrotask(r));
    const review = provider.sessions[1];
    expect(review.spec.speed).toBe("fast");
    expect(review.spec.codeMode).toBeUndefined();
    expect(review.spec).toMatchObject({ folder: "/tmp/trees/p1/1.1", project: "/Users/me/Code/field-notes", permission: "read", tools: { url: "test://0", names: ["report_review"] } });
    expect(await calls[0].handler("report_review", { task: "1.1", checks: [{ check: "A", met: true, why: "Inspected the submitted diff." }] })).toEqual({ text: "Recorded." });
    expect(await calls[0].handler("submit_for_review", { message: "m", summary: "s" })).toMatchObject({ error: true });
    expect((await calls[0].handler("report_review", { checks: [] })).text).toMatch(/^Nothing was recorded: /);
    expect(heard).toEqual(["orchestrator finished", "approve-plan", `${qa.id} finished`, `${qa.id}:report_review`]);
    // What a reviewer says is in its terminal, not in the owner's conversation with the Project Lead.
    const m = engine.snapshot().missions[0];
    expect(m.events.filter((e) => e.kind === "reply").map((e) => e.from)).toEqual(["Project Lead"]);
    expect(m.team.find((r) => r.id === qa.id)!.terminal.some((l) => l.s.includes("Heard: Review task 1.1"))).toBe(true);
    hold = true;
    engine.send({ type: "say", project: "p1", text: "Status?" });
    crew!.tell(qa.id, "Review again", "/tmp/trees/p1/1.1");
    crew!.tell(qa.id, "Queued review", "/tmp/trees/p1/1.1");
    await new Promise<void>((r) => macrotask(r));
    engine.send({ type: "pause-team", project: "p1", paused: true });
    expect(provider.sessions.map(s => s.interrupted)).toEqual([1, 1]);
    expect(review.heard).not.toContain("Queued review");
    await engine.stop();
  });
});

const clock0 = new Date(2026, 11, 3, 10, 0).getTime();
