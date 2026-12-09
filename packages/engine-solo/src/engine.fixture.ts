import type { Clock, LogStore, SessionWorktrees } from "@shiproom/host-port";
import type { AgentEvent, Command, MissionState } from "@shiproom/protocol";
import { scriptedProvider, type AgentProvider, type ScriptedOptions } from "@shiproom/provider-port";
import { library } from "@shiproom/role-packs";
import { createSoloEngine } from "./engine";

// The engine knows no platform, so neither do its types; the test runner gives it a timer.
declare function setTimeout(fn: () => void, ms: number): unknown;
export const macrotask = (fn: () => void) => { setTimeout(fn, 0); };

// ---------- the machine, in a few lines of memory ----------
export function memoryLogs() {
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

export function manualClock(start = new Date(2026, 11, 3, 10, 0).getTime()) {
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
export const answer = (text: string, message = "m1"): AgentEvent[] => [
  { type: "writing", message, text: text.slice(0, 4) },
  { type: "said", message, text },
  { type: "turn-finished", usage: USED, costUsd: 0.01, interrupted: false },
];
export const T = (id: string) => library.find((t) => t.id === id)!;
export const create: Extract<Command, { type: "create-mission" }> = { type: "create-mission", id: "p1", name: "Field Notes", repo: "~/Code/field-notes", folder: "/Users/me/Code/field-notes", fresh: false, team: [T("orchestrator"), T("lead")] };

export async function setup(script: Partial<ScriptedOptions> = {}, given?: { worktrees?: SessionWorktrees; logs?: ReturnType<typeof memoryLogs>; clock?: ReturnType<typeof manualClock>; providers?: AgentProvider[] }) {
  const logs = given?.logs ?? memoryLogs();
  const clock = given?.clock ?? manualClock();
  let turns = 0;
  const provider = scriptedProvider({ turn: (text) => answer(`You said: ${text}`, `m${++turns}`), ...script });
  const errors: string[] = [];
  let n = 0;
  const engine = await createSoloEngine({ worktrees: given?.worktrees, providers: given?.providers ?? [provider], logs, clock, onError: (what) => errors.push(what), id: () => `id${++n}` });
  const project = (): MissionState => engine.snapshot().missions.find((m) => m.meta.id === "p1")!;
  const lead = () => project().team.find((r) => r.kind === "orchestrator")!;
  // Everything already under way finishes: the tool's look and the writes behind it are promises, not timers.
  const settled = () => new Promise<void>((resolve) => macrotask(resolve));
  return { engine, provider, logs, clock, errors, project, lead, settled };
}
export const kinds = (logs: ReturnType<typeof memoryLogs>, name = "project-p1") => (logs.kept.get(name) ?? []).map((f) => (f as { type: string }).type);
