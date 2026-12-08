// A provider that plays a script instead of running a tool. It lives beside the port so that whatever is on
// the other side of it (an engine, its tests) can run with no vendor installed and no model called.
import type { ProviderId } from "@shiproom/domain";
import type { AgentEvent, Model, Provider, SessionSpec } from "@shiproom/protocol";
import type { AgentProvider, AgentSession, Capability } from "./provider";

export interface ScriptedOptions {
  id?: ProviderId;
  models?: Model[];
  capabilities?: Capability[];
  /** What detect() reports. Left out, an installed and signed-in tool. */
  status?: Partial<Provider>;
  /** What the agent does when it is told `text`: the events of one turn, in order. */
  turn(text: string, spec: SessionSpec): AgentEvent[];
  /** Hands each turn's events over later instead of at once: `play` reports the next event each time it is called. */
  hold?: (play: () => boolean) => void;
}

export interface ScriptedProvider extends AgentProvider {
  /** Every session that was started, with what it was started with and told, for a test to read. */
  sessions: { spec: SessionSpec; heard: string[]; interrupted: number; closed: boolean; answers: { request: string; allow: boolean; remember: boolean }[] }[];
}

export function scriptedProvider(options: ScriptedOptions): ScriptedProvider {
  const id = options.id ?? "claude";
  const sessions: ScriptedProvider["sessions"] = [];
  let count = 0;
  return {
    id, sessions,
    models: options.models ?? [{ id: "script-1", name: "Script 1", provider: id, note: "", reasoning: ["Low", "High"], defaultReasoning: "High" }],
    has: (c) => (options.capabilities ?? ["resume", "interrupt", "cost", "usage-window"]).includes(c),
    detect: async () => ({ id, name: "Scripted", cli: "scripted", version: "1.0.0", account: "Test", plan: "Test", signedIn: true, usage: 0, windowResets: "", status: "ready", ...options.status }),
    start(spec, report): AgentSession {
      const record: ScriptedProvider["sessions"][number] = { spec, heard: [], interrupted: 0, closed: false, answers: [] };
      sessions.push(record);
      const vendorSession = spec.resume ?? `script-session-${++count}`;
      let began = false;
      let queue: AgentEvent[] = [];
      const play = () => {
        const next = queue.shift();
        if (!next || record.closed) return false;
        report(next);
        return queue.length > 0;
      };
      return {
        send(text) {
          if (record.closed) return;
          record.heard.push(text);
          if (!began) { began = true; queue.push({ type: "started", session: vendorSession, model: spec.model, paidBy: "subscription" }); }
          queue.push(...options.turn(text, spec));
          if (options.hold) options.hold(play); else while (play()) { /* all of it, now */ }
        },
        interrupt() {
          if (record.closed || !queue.length) return;
          record.interrupted++;
          queue = [];
          report({ type: "turn-finished", usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: null, interrupted: true });
        },
        answer(request, allow, _why, remember) { if (!record.closed) record.answers.push({ request, allow, remember: !!remember }); },
        close() { if (record.closed) return; record.closed = true; report({ type: "closed", clean: true }); },
      };
    },
  };
}
