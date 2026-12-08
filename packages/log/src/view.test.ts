import { describe, expect, it } from "vitest";
import { isFact, isSetting, type Fact, type Member } from "./facts";
import { setting, type Settings } from "./settings";
import { fold, step, withLive } from "./view";

const lead: Member = { id: "orchestrator", name: "", title: "Project Lead", kind: "orchestrator", focus: "Talks with the owner.", provider: "claude", model: "opus-5.5", trigger: "Always on", rules: [], checks: [] };
const architect: Member = { ...lead, id: "lead-1", title: "Architect", kind: "lead" };
const created: Fact = { type: "created", at: 1000, id: "p1", name: "Field Notes", repo: "~/Code/field-notes", folder: "/Users/me/Code/field-notes", fresh: false, team: [lead, architect] };
const USED = { input: 10, output: 5, cacheRead: 100, cacheWrite: 0 };
const project = (...facts: Fact[]) => fold([created, ...facts])!;

describe("a project worked out from its facts", () => {
  it("begins with a team and nothing said", () => {
    const p = project();
    expect(p).toMatchObject({ id: "p1", folder: "/Users/me/Code/field-notes", createdAt: 1000, sessions: {} });
    expect(p.mission.phase).toBe("ready");
    expect(p.mission.events).toEqual([]);
    expect(p.mission.team.map((r) => [r.title, r.authority, r.status])).toEqual([["Project Lead", "talk", "waiting"], ["Architect", "read", "idle"]]);
  });

  it("is nothing without its beginning", () => {
    expect(fold([])).toBeNull();
    expect(fold([{ type: "owner-said", at: 1, id: "y1", text: "Hello" }])).toBeNull();
  });

  it("puts what was said in order, with when it was said", () => {
    const at = new Date(2026, 11, 3, 9, 5).getTime();
    const p = project(
      { type: "owner-said", at, id: "y1", text: "What is this?" },
      { type: "agent-said", at: at + 60_000, role: "orchestrator", id: "m1", text: "A notes app." },
    );
    expect(p.mission.events).toEqual([
      { id: "y1", kind: "you", from: "You", time: "09:05", at, body: "What is this?", attachments: undefined },
      { id: "msg-m1", kind: "reply", from: "Project Lead", time: "09:06", at: at + 60_000, body: "A notes app." },
    ]);
  });

  it("keeps a message that grew as one entry, and prints only what was added", () => {
    const p = project(
      { type: "agent-said", at: 2000, role: "orchestrator", id: "m1", text: "Let me look." },
      { type: "tool-used", at: 2500, role: "orchestrator", tool: "Read", what: "README.md", ok: true },
      { type: "agent-said", at: 3000, role: "orchestrator", id: "m1", text: "Let me look.\n\nIt is a notes app." },
    );
    expect(p.mission.events.map((e) => e.body)).toEqual(["Let me look.\n\nIt is a notes app."]);
    expect(p.mission.team[0].terminal.map((l) => l.s)).toEqual(["Let me look.", "  ⎿ Read README.md", "It is a notes app."]);
  });

  it("streams each member’s own words and restores the completed updates from history", () => {
    const fact = { type: "agent-said", at: 2000, role: architect.id, id: "m1", text: "I checked the retry path." } as const;
    const live = withLive(project().mission, { role: architect.id, doing: "Writing", tools: [], writing: { message: fact.id, text: "I checked", at: 1900 } });
    const saved = project({ ...fact, role: lead.id, text: "Starting." }, fact, { ...fact, text: fact.text + " It passed." });
    expect(live.events[0]).toMatchObject({ kind: "agent-update", from: "Architect", body: "I checked" });
    expect(saved.mission.events.map(e => e.body)).toEqual(["Starting.", "I checked the retry path. It passed."]);
    expect(saved.mission.events[1].id).toBe(live.events[0].id);
    expect(project({ ...fact, text: "Checkpoint-1 CLEAR" }, { ...fact, text: "Checkpoint-2 Check retries." },
      { type: "progress-finding", at: 2100, role: architect.id, id: fact.id, task: "1.1", text: "Check retries." }
    ).mission.events.map(e => e.body)).toEqual(["Check retries."]);
  });

  it("adds up what a member used, and shows a cost only where an API key is charged", () => {
    const turn = (costUsd: number | null): Fact => ({ type: "turn-finished", at: 2000, role: "orchestrator", usage: USED, costUsd, interrupted: false });
    const session = (paidBy: "subscription" | "api-key"): Fact => ({ type: "session-started", at: 1500, role: "orchestrator", session: "s1", model: "opus", paidBy });
    expect(project(turn(null)).mission.team[0].used).toEqual({ tokens: 115, costUsd: null });
    // On a subscription the tool's estimate is not what the owner pays, so it is not shown as a cost.
    const onPlan = project(session("subscription"), turn(0.02), turn(0.03)).mission.team[0];
    expect(onPlan).toMatchObject({ turns: 2, used: { tokens: 230, costUsd: null }, status: "waiting" });
    expect(onPlan.terminal.at(-1)!.s).toBe("— done · 115 tokens —");
    const onKey = project(session("api-key"), turn(0.02), turn(0.03), turn(null), turn(0.004)).mission.team[0];
    expect(onKey.used!.tokens).toBe(460);
    expect(onKey.used!.costUsd).toBeCloseTo(0.054);
    expect(onKey.terminal.at(-1)!.s).toBe("— done · 115 tokens · under $0.01 —");
  });

  it("shows a refused tool and a failed call in the member's terminal, and a failed turn to the owner", () => {
    const p = project(
      { type: "tool-used", at: 2000, role: "orchestrator", tool: "Grep", what: "TODO", ok: false },
      { type: "refused", at: 2100, role: "orchestrator", tool: "Bash", why: "not allowed here" },
      { type: "turn-failed", at: 2200, role: "orchestrator", why: "The usage limit was reached." },
    );
    expect(p.mission.team[0].terminal.map((l) => [l.t, l.s])).toEqual([
      ["tool", "  ⎿ Grep TODO"], ["err", "    ✗ did not work"], ["warn", "  ⎿ Bash refused: not allowed here"], ["err", "The usage limit was reached."],
    ]);
    expect(p.mission.team[0]).toMatchObject({ status: "blocked", task: "Could not answer" });
    expect(p.mission.events.at(-1)).toMatchObject({ kind: "guard", title: "The Project Lead could not answer", body: "The usage limit was reached." });
  });

  it("remembers each member's session with its tool", () => {
    const p = project({ type: "session-started", at: 2000, role: "orchestrator", session: "abc", model: "opus", paidBy: "api-key", version: "2.1.336" });
    // A log from before there was a second tool does not name it: its sessions were Claude Code's.
    expect(p.sessions).toEqual({ orchestrator: { id: "abc", model: "opus", paidBy: "api-key", provider: "claude" } });
    expect(p.mission.team[0].terminal.at(-1)!.s).toBe("2.1.336 · opus · read-only · an API key");
    const codex = project({ type: "session-started", at: 2000, role: "orchestrator", session: "019e", model: "gpt-6.2-sol", paidBy: "subscription", version: "0.171.0", provider: "codex" });
    expect(codex.sessions.orchestrator).toEqual({ id: "019e", model: "gpt-6.2-sol", paidBy: "subscription", provider: "codex" });
  });

  it("changes a member's settings without losing what it has done, and never removes the Project Lead", () => {
    const p = project(
      { type: "turn-finished", at: 2000, role: "orchestrator", usage: USED, costUsd: null, interrupted: false },
      { type: "member-set", at: 3000, member: { ...lead, model: "sonnet-5.5", reasoning: "High" } },
      { type: "member-set", at: 3100, member: { ...architect, id: "qa-1", title: "QA Specialist", kind: "reviewer" } },
      { type: "member-removed", at: 3200, role: "lead-1" },
      { type: "member-removed", at: 3300, role: "orchestrator" },
    );
    expect(p.mission.team.map((r) => r.title)).toEqual(["Project Lead", "QA Specialist"]);
    expect(p.mission.team[0]).toMatchObject({ model: "sonnet-5.5", reasoning: "High", turns: 1 });
  });

  it("hands back the same project when a fact changes nothing", () => {
    const p = project();
    expect(step(p, { type: "paused", at: 2, paused: false })).toBe(p);
    expect(step(p, { type: "tool-used", at: 2, role: "nobody", tool: "Read", what: "", ok: true })).toBe(p);
    expect(step(p, created)).toBe(p);
  });

  it("lays what is happening now over the project without changing it", () => {
    const p = project({ type: "owner-said", at: 2000, id: "y1", text: "Hello" });
    const shown = withLive(p.mission, { role: "orchestrator", doing: "Reading README.md", tools: [{ call: "c1", tool: "Read", what: "README.md" }], writing: { message: "m1", text: "It is", at: 2500 } });
    expect(shown.team[0]).toMatchObject({ status: "working", task: "Reading README.md" });
    expect(shown.team[0].terminal.at(-1)!.s).toBe("  ⎿ Read README.md …");
    expect(shown.events.at(-1)).toMatchObject({ id: "msg-m1", body: "It is" });
    expect(p.mission.events).toHaveLength(1);
    expect(withLive(p.mission, undefined)).toBe(p.mission);
  });
});

describe("a log read back", () => {
  it("takes only facts with every field of the right kind", () => {
    expect(isFact(created)).toBe(true);
    expect(isFact({ ...created, folder: "" })).toBe(false);
    expect(isFact({ ...created, team: [{ ...lead, kind: "root" }] })).toBe(false);
    expect(isFact({ type: "turn-finished", at: 1, role: "orchestrator", usage: USED, costUsd: null, interrupted: false })).toBe(true);
    expect(isFact({ type: "turn-finished", at: 1, role: "orchestrator", usage: { input: -1 }, costUsd: null, interrupted: false })).toBe(false);
    expect(isFact({ type: "owner-said", id: "y1", text: "no time" })).toBe(false);
    expect(isFact({ type: "constructor", at: 1 })).toBe(false);
    expect(isFact(null)).toBe(false);
    expect(isSetting({ type: "autonomy", at: 1, what: "Change architecture", rule: "ask" })).toBe(true);
    expect(isSetting({ type: "autonomy", at: 1, what: "Change architecture", rule: "sometimes" })).toBe(false);
  });
});

describe("the settings that belong to no project", () => {
  const start: Settings = { autonomy: { "Change architecture": "ask" }, templates: [], open: "" };
  it("gives a rule only to what there is a rule for", () => {
    expect(setting(start, { type: "autonomy", at: 1, what: "Change architecture", rule: "free" }).autonomy).toEqual({ "Change architecture": "free" });
    expect(setting(start, { type: "autonomy", at: 1, what: "__proto__", rule: "free" })).toBe(start);
    expect(setting(start, { type: "opened", at: 1, id: "" })).toBe(start);
  });
});
