// The members' sessions: one open session of its vendor's tool per member per project, started when the member
// is first handed a message and kept between turns. This is the plumbing every member shares: carrying a
// session on, retelling a conversation the tool cannot reopen, approvals, stopping, and what each member is
// doing right now. Who is handed what is decided elsewhere: by the owner for the Project Lead, and by a team
// engine for everyone else (record 0008).
import { permissionFor } from "@shiproom/domain";
import type { Clock, ToolServer } from "@shiproom/host-port";
import type { Fact, Live, Project } from "@shiproom/log";
import { reasoningFor, TOOLS, type AgentEvent, type Provider, type Role, type SessionSpec, type ToolName } from "@shiproom/protocol";
import type { AgentProvider, AgentSession } from "@shiproom/provider-port";
import { instructionsFor } from "@shiproom/role-packs";
import type { Ending } from "@shiproom/team-port";

const IDLE_MS = 10 * 60_000; // a tool nobody has talked to for this long is closed; its conversation is carried on later
const RECALL = 12_000; // how much of the conversation is retold when the tool cannot reopen its own session
const STOP_MS = 10_000; // a turn asked to stop that is still going this much later is ended by closing its tool

/** A message for a member, and the folder its session is to run in to answer it. */
interface Message { text: string; folder: string }

/** One member's tool, while it is open. */
export interface Run {
  project: string;
  role: string;
  session: AgentSession;
  provider: AgentProvider;
  folder: string; // where the session runs
  /** What it was started with: tool, model, reasoning, instructions, level, folder. A member whose key changes gets a new session. */
  key: string;
  resumed: boolean;
  began: boolean; // the tool reported that it is running
  current: string | null; // what it is answering now
  queue: Message[]; // handed to it while it was answering
  tools: Map<string, { tool: string; what: string }>;
  stale: boolean; // to be closed when it has answered
  stopping: boolean; // being stopped by closing it, because its tool cannot stop a turn
  /**
   * Closed, or asked to close. A tool takes a moment to end after it is asked to, and what it reports meanwhile
   * belongs to nothing: from the moment it is asked, the run is out of `runs` and never handed a message again.
   */
  closed: boolean;
  retired: boolean; // closed by the engine while it owed nothing
  retell: boolean; // a new session after an earlier one it cannot carry on: its first message carries the conversation so far
  asked: Map<string, string>; // what its tool asked the owner that is not answered yet
  endpoint?: { close(): void }; // where its Shiproom tools are served
  idle?: () => void;
  stopTimer?: () => void;
}

const DOING: Record<string, string> = { Command: "Running", Read: "Reading", Grep: "Searching for", Glob: "Looking for", WebFetch: "Opening", WebSearch: "Searching the web for", Edit: "Changing", Write: "Writing", Bash: "Running" };
const TELLING: Record<string, string> = {
  propose_work: "Writing the proposal", submit_for_review: "Handing the change to review", report_review: "Reporting the review",
  settle_list: "Settling the round's list", raise_decision: "Writing a decision for you",
};
const doing = (tool: string, what: string) => (tool === "Shiproom" ? TELLING[what] ?? "Telling Shiproom" : what ? `${DOING[tool] ?? tool} ${what}` : DOING[tool] ?? tool);

export interface MembersContext {
  teamSpeed?: () => import("@shiproom/protocol").TeamSpeed | undefined;
  providerModes?: () => import("@shiproom/protocol").ProviderModes | undefined;
  teamAllowed?: () => Promise<boolean>;
  providers: AgentProvider[];
  clock: Clock;
  projects: Map<string, Project>;
  record(id: string, fact: Fact): void;
  changed(): void;
  changedSoon(): void;
  complain(what: string, error?: unknown): void;
  /** What is installed now, looking again when `fresh`. */
  detected(): Provider[];
  detect(): Promise<void>;
  recheck(): Promise<void>;
  stopped(): boolean;
  /** The tools this version runs, by name, as the owner knows them: "Claude Code or Codex". */
  toolNames(and: string): string;
  /** Where a team runs: its tools for a member, and what to do with a call or a turn's end. */
  team?: {
    server: ToolServer;
    tools(p: Project, member: Role): ToolName[];
    call(id: string, member: string, name: string, input: unknown): Promise<{ text: string; error?: boolean }>;
    ended(id: string, member: string, how: Ending): void;
  };
}

export function members(ctx: MembersContext) {
  const { providers, clock, projects } = ctx;
  const runs = new Map<string, Run>();
  const live = new Map<string, Map<string, Live>>();
  // Members being handed a message whose session is still starting, and what was handed to them meanwhile.
  const opening = new Map<string, Message[]>();
  const keyOf2 = (id: string, member: string) => `${id}\n${member}`;
  const runOf = (id: string, member: string) => runs.get(keyOf2(id, member));
  const runsOf = (id: string) => [...runs.values()].filter((r) => r.project === id);

  // ---------- what each member is doing now ----------
  const liveOf = (id: string, member: string) => live.get(id)?.get(member);
  function setLive(id: string, member: string, l: Live | undefined) {
    const all = live.get(id) ?? new Map<string, Live>();
    if (l) all.set(member, l); else all.delete(member);
    if (all.size) live.set(id, all); else live.delete(id);
  }
  const livesOf = (id: string) => [...(live.get(id)?.values() ?? [])];

  // ---------- what a session is started with ----------
  const team = !!ctx.team;
  const leadOf = (p: Project) => p.mission.team.find((r) => r.kind === "orchestrator");
  function specOf(p: Project, member: Role, folder: string): Omit<SessionSpec, "resume" | "tools"> {
    const models = providers.flatMap((x) => x.models);
    const provider = providers.find((x) => x.id === member.provider);
    // One level for the project, set beside the Project Lead (decision 6b): a member that changes code works at
    // it, one that reviews always only reads. While a team runs, the Project Lead changes no code (decision 1).
    const permission = team && member.kind === "orchestrator" ? "read" : permissionFor(member.authority, p.mission.permission ?? "read");
    const mode = (member.kind === "orchestrator" || member.kind === "implementor") && (member.provider === "claude" || member.provider === "codex")
      ? ctx.providerModes?.()?.[member.provider] : undefined;
    const speed = ctx.teamSpeed?.();
    const supportsFastMode = provider?.models.some(m => m.id === member.model && m.supportsFastMode);
    const trustedProject = (p.mission.checkout && projects.get(p.mission.checkout.parent)?.folder) || p.folder;
    return {
      ...(supportsFastMode && speed && speed !== "provider" && { speed }),
      ...(mode && mode !== "default" && { codeMode: mode }),
      folder, title: member.title, model: member.model, permission,
      ...(folder !== trustedProject ? { project: trustedProject } : {}),
      effort: reasoningFor(models, member.model, member.reasoning) || undefined,
      instructions: instructionsFor(member, {
        project: p.mission.meta.name, repo: p.mission.meta.repo, fresh: !!p.mission.fresh, permission, commands: !!provider?.has("commands"),
        teammates: p.mission.team.filter((r) => r.id !== member.id).map((r) => r.title), teamRunning: team,
      }),
    };
  }
  // Anything that changes what the session is started with makes it another session: the conversation carries
  // on in a new one from the next message.
  const keyOf = (p: Project, member: Role, folder: string) => JSON.stringify([member.provider, specOf(p, member, folder)]);

  /** Closes a run that owes no answer, at once as far as the engine is concerned. */
  function retire(run: Run) {
    if (run.closed) return;
    run.closed = true; run.retired = true;
    run.idle?.(); run.stopTimer?.();
    run.endpoint?.close();
    if (runs.get(keyOf2(run.project, run.role)) === run) runs.delete(keyOf2(run.project, run.role));
    run.session.close();
  }
  /** A run that is answering is closed when it has answered; one that is not, now. */
  function retireOrMark(run: Run) {
    if (run.closed) return;
    if (run.current === null) retire(run); else run.stale = true;
  }
  /** Sessions that no longer match what they would be started with now are renewed after their turn. */
  function refresh(id: string) {
    const p = projects.get(id);
    if (!p) return;
    for (const run of runsOf(id)) {
      const member = p.mission.team.find((r) => r.id === run.role);
      if (!member || run.key !== keyOf(p, member, run.folder)) retireOrMark(run);
    }
  }

  /** Starts a member's session. With Shiproom tools to serve, once their address is open; without, at once. */
  function open(p: Project, member: Role, provider: AgentProvider, folder: string, fresh = false): Run | Promise<Run> {
    const was = runOf(p.id, member.id);
    if (was) retire(was);
    // Only the tool that made a session, in the folder it ran in, can carry it on. Otherwise the Project Lead is
    // told the conversation so far with the next message; any other member is handed its work afresh.
    const prior = fresh ? undefined : p.sessions[member.id];
    const own = prior && prior.provider === provider.id && provider.has("resume") && (prior.folder ?? p.folder) === folder ? prior : undefined;
    const lead = member.kind === "orchestrator";
    const run: Run = {
      project: p.id, role: member.id, session: null as unknown as AgentSession, provider, folder, key: keyOf(p, member, folder),
      resumed: !!own, retell: lead && !!prior && !own, began: false, current: null, queue: [], tools: new Map(),
      stale: false, stopping: false, closed: false, retired: false, asked: new Map(),
    };
    runs.set(keyOf2(p.id, member.id), run);
    const start = (tools?: SessionSpec["tools"]) => {
      run.session = provider.start({ ...specOf(p, member, folder), resume: own?.id, tools }, (event) => heard(run, event));
      return run;
    };
    const names = ctx.team?.tools(p, member) ?? [];
    if (!ctx.team || !names.length) return start();
    run.session = { send() {}, interrupt() {}, answer() {}, close() {} }; // nothing to close until it starts
    return ctx.team.server.open(names.map((n) => TOOLS[n]), (name, input) => ctx.team!.call(p.id, member.id, name, input)).then((endpoint) => {
      run.endpoint = endpoint;
      if (run.closed) { endpoint.close(); return run; } // retired while its tools were being opened
      return start({ url: endpoint.url, names });
    }, (error) => {
      // No session without its tools: the stand-in goes, so the next message starts one afresh.
      run.closed = true; run.retired = true;
      if (runs.get(keyOf2(p.id, member.id)) === run) runs.delete(keyOf2(p.id, member.id));
      throw error;
    });
  }

  function ask(run: Run, text: string) {
    run.idle?.(); run.idle = undefined;
    run.current = text;
    setLive(run.project, run.role, { role: run.role, doing: run.began ? "Working" : "Starting", tools: [] });
    ctx.changed();
    run.session.send(text);
  }

  const blocker = (p: Provider | undefined, title: string) =>
    !p ? `The ${title} is set to a tool this version of Shiproom cannot run yet. Give it a model from ${ctx.toolNames(" or ")} in its settings.`
    : p.status === "unavailable" ? p.problem ?? "The provider connection failed."
    : p.status === "missing" ? `${p.name} isn't installed on this computer.${p.fix ? ` Install it with \`${p.fix}\` in a terminal, then send your message again.` : ""}`
    : p.status === "signed-out" ? `${p.name} isn't signed in.${p.fix ? ` Run \`${p.fix}\` in a terminal, then send your message again.` : ""}`
    : p.status === "update" ? `${p.name} ${p.version} needs updating${p.latest ? ` to ${p.latest}` : ""}.`
    : null;

  /** Hands a member a message: now, or when it has answered what it is on. `folder` is where its session runs. */
  async function deliver(id: string, memberId: string, text: string, folder?: string): Promise<void> {
    const key = keyOf2(id, memberId);
    let p = projects.get(id);
    let member = p?.mission.team.find((r) => r.id === memberId);
    if (!p || p.mission.paused || !member) return;
    const where = folder ?? p.folder;
    const waiting = opening.get(key);
    if (waiting) { waiting.push({ text, folder: where }); return; }
    const running = runs.get(key);
    if (running && !running.closed && running.current !== null) { running.queue.push({ text, folder: where }); return; }
    const pending: Message[] = [];
    opening.set(key, pending);
    const cancelled = () => opening.get(key) !== pending || ctx.stopped();
    ctx.changed();
    try {
      if (ctx.teamAllowed && !await ctx.teamAllowed().catch(() => false)) {
        if (cancelled()) return;
        ctx.record(id, { type: "turn-failed", at: clock.now(), role: memberId, why: "Could not verify your team subscription. Check Settings → About & licence, then retry." });
        ctx.changed();
        ctx.team?.ended(id, memberId, "failed");
        return;
      }
      if (cancelled()) return;
      const provider = providers.find((x) => x.id === member!.provider);
      let why = blocker(provider ? ctx.detected().find((d) => d.id === provider.id) : undefined, member.title);
      if (why && provider) {
        // It may have been put right since it was last looked at: look again before saying no.
        const checking: Live = { role: memberId, doing: "Checking the tool", tools: [] };
        setLive(id, memberId, checking);
        ctx.changed();
        await ctx.detect();
        if (liveOf(id, memberId) === checking) setLive(id, memberId, undefined);
        why = blocker(ctx.detected().find((d) => d.id === provider.id), member.title);
        p = projects.get(id); member = p?.mission.team.find((r) => r.id === memberId);
        if (cancelled() || !p || !member) return ctx.changed();
      }
      if (why || !provider) {
        ctx.record(id, { type: "turn-failed", at: clock.now(), role: memberId, why: why! });
        ctx.changed();
        ctx.team?.ended(id, memberId, "failed");
        return;
      }
      const again = runs.get(key);
      if (again && !again.closed && again.current !== null) { again.queue.push({ text, folder: where }); return ctx.changed(); }
      const made = again && !again.closed && !again.stale && again.key === keyOf(p, member, where) ? again : open(p, member, provider, where);
      let run: Run;
      try { run = made instanceof Promise ? await made : made; } catch (error) {
        if (cancelled()) return;
        // Its session could not start: said where the owner sees it, and the team engine holds what it was for.
        ctx.complain(`The ${member.title}'s session could not be started.`, error);
        ctx.record(id, { type: "turn-failed", at: clock.now(), role: memberId, why: `Shiproom could not start the ${member.title}'s session: ${error instanceof Error ? error.message : String(error)}` });
        ctx.changed();
        ctx.team?.ended(id, memberId, "failed");
        return;
      }
      if (run.closed || cancelled()) return; // the project or member went away while its session was opening
      const retell = run.retell;
      run.retell = false;
      ask(run, retell ? retold(p, text) : text);
    } finally {
      if (opening.get(key) === pending) {
        opening.delete(key);
        const run = runs.get(key);
        if (run && !run.closed && run.current !== null) run.queue.push(...pending);
        else handOn(id, memberId, pending);
        ctx.changed();
      }
    }
  }
  /** Hands a member several messages, one after the other. */
  function handOn(id: string, member: string, messages: Message[]) {
    void messages.reduce((before, m) => before.then(() => deliver(id, member, m.text, m.folder)), Promise.resolve())
      .catch((error) => ctx.complain("A message could not be handed to a member of the team.", error));
  }

  /** The turn is over, however it ended: what was handed over meanwhile is next, or the tool is left to rest. */
  function rest(run: Run) {
    run.current = null;
    run.stopping = false;
    run.asked.clear(); // a turn that ended asks nothing any more
    run.stopTimer?.(); run.stopTimer = undefined;
    run.tools.clear();
    setLive(run.project, run.role, undefined);
    const next = run.queue[0];
    // What was handed over while it answered goes to a new session when this one is done with, or is for
    // another folder (a reviewer asked about two engineers' changes), one message after the other.
    if (run.closed || run.stale || (next && next.folder !== run.folder)) {
      retire(run);
      const waiting = run.queue;
      run.queue = [];
      return handOn(run.project, run.role, waiting);
    }
    if (next !== undefined) { run.queue.shift(); return ask(run, next.text); }
    run.idle = clock.after(IDLE_MS, () => { if (run.current === null) retire(run); });
  }

  // What the conversation was, for a Project Lead whose tool cannot reopen its own session.
  function retold(p: Project, text: string) {
    const lines = p.mission.events.filter((e) => e.kind === "you" || e.kind === "reply").slice(0, -1).map((e) => `${e.kind === "you" ? "Owner" : "You"}: ${e.body}`);
    if (!lines.length) return text;
    return `You are taking over a conversation from an earlier session you cannot reopen. This is the conversation so far, from Shiproom's log:\n\n${lines.join("\n\n").slice(-RECALL)}\n\nThe owner now says:\n\n${text}`;
  }

  /** A turn ended: the member rests, then the team engine hears of it. */
  function over(run: Run, how: Ending) {
    rest(run);
    ctx.changed();
    ctx.team?.ended(run.project, run.role, how);
  }

  function heard(run: Run, event: AgentEvent) {
    const id = run.project;
    const p = projects.get(id);
    if (!p || ctx.stopped() || run.retired) return; // a run closed while it owed nothing has nothing more to say
    const at = clock.now();
    const now = liveOf(id, run.role);
    const set = (l: Partial<Live>) => { if (now) setLive(id, run.role, { ...now, ...l }); };
    switch (event.type) {
      case "started": {
        run.began = true;
        const was = p.sessions[run.role];
        const folder = run.folder === p.folder ? undefined : run.folder;
        const { permission: level, codeMode } = JSON.parse(run.key)[1] as SessionSpec;
        if (!was || was.id !== event.session || was.model !== event.model || was.paidBy !== event.paidBy || was.provider !== run.provider.id || was.folder !== folder || was.level !== level || was.codeMode !== codeMode) {
          ctx.record(id, { type: "session-started", at, role: run.role, session: event.session, model: event.model, paidBy: event.paidBy, version: event.version, provider: run.provider.id, folder, level, codeMode });
        }
        paid(run.provider.id, event.paidBy);
        set({ doing: "Working" });
        return ctx.changed();
      }
      case "writing":
        if (!now) return;
        setLive(id, run.role, { ...now, doing: "Writing", writing: { message: event.message, text: event.text, at: now.writing?.message === event.message ? now.writing.at : at } });
        return ctx.changedSoon();
      case "said":
        ctx.record(id, { type: "agent-said", at, role: run.role, id: event.message, text: event.text });
        set({ doing: "Working", writing: undefined });
        return ctx.changed();
      case "tool-started":
        run.tools.set(event.call, { tool: event.tool, what: event.what });
        set({ doing: doing(event.tool, event.what), tools: [...run.tools].map(([call, t]) => ({ call, ...t })) });
        return ctx.changed();
      case "tool-finished": {
        const t = run.tools.get(event.call);
        if (!t) return;
        run.tools.delete(event.call);
        ctx.record(id, { type: "tool-used", at, role: run.role, tool: t.tool, what: t.what, ok: event.ok });
        set({ doing: "Working", tools: [...run.tools].map(([call, x]) => ({ call, ...x })) });
        return ctx.changed();
      }
      case "refused":
        ctx.record(id, { type: "refused", at, role: run.role, tool: event.tool, why: event.why });
        return ctx.changed();
      // The tool wants to do what the project's level does not cover: the owner is asked, and it waits.
      case "permission-asked": {
        if (run.current === null || [...run.asked.values()].includes(event.request)) return;
        let request = event.request;
        const events = projects.get(id)?.mission.events ?? [];
        while (events.some(e => e.approval?.request === request)) request += "-next";
        run.asked.set(request, event.request);
        ctx.record(id, { type: "permission-asked", at, role: run.role, request, questions: event.questions, tool: event.tool, what: event.what, why: event.why, canRemember: !!event.canRemember });
        set({ doing: "Waiting for you" });
        return ctx.changed();
      }
      case "request-expired": {
        const entry = [...run.asked].find(([, raw]) => raw === event.request);
        if (!entry) return;
        run.asked.delete(entry[0]);
        ctx.record(id, { type: "request-expired", at, request: entry[0] });
        const now = liveOf(id, run.role);
        if (now && !run.asked.size) setLive(id, run.role, { ...now, doing: "Working" });
        return ctx.changed();
      }
      case "permission-answered": return;
      case "usage-window":
        window(run.provider.id, event.used, event.resetsAt);
        return ctx.changed();
      case "turn-finished":
        if (run.current === null) return;
        // What it had written when it was stopped stays: the owner read it, and may have stopped it because of it.
        if (event.interrupted && now?.writing?.text) ctx.record(id, { type: "agent-said", at, role: run.role, id: now.writing.message, text: now.writing.text });
        ctx.record(id, { type: "turn-finished", at, role: run.role, usage: event.usage, costUsd: event.costUsd, interrupted: event.interrupted });
        return over(run, event.interrupted ? "stopped" : "finished");
      case "turn-failed":
        if (run.current === null) return;
        ctx.record(id, { type: "turn-failed", at, role: run.role, why: event.why });
        void ctx.recheck(); // it may have failed because the tool was signed out
        return over(run, "failed");
      case "closed": {
        run.closed = true;
        run.idle?.(); run.stopTimer?.();
        run.endpoint?.close();
        if (runs.get(keyOf2(id, run.role)) === run) runs.delete(keyOf2(id, run.role));
        const text = run.current;
        if (text === null) return;
        // It stopped while it owed an answer.
        if (run.stopping) {
          ctx.record(id, { type: "turn-finished", at, role: run.role, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: null, interrupted: true });
          return over(run, "stopped");
        }
        if (run.resumed && !run.began) {
          // The tool no longer has the session it was asked to carry on: start a new one with the same message.
          const member = p.mission.team.find((r) => r.id === run.role);
          if (member) {
            // Messages handed over while it starts again wait for it, as with any session that is starting
            // (unless a delivery under way already gathers them, and hands them on when it is done).
            const key = keyOf2(id, run.role), queue = run.queue, owns = !opening.has(key);
            if (owns) opening.set(key, []);
            void Promise.resolve(open(p, member, run.provider, run.folder, true)).then((fresh) => {
              if (fresh.closed) return handOn(id, run.role, queue);
              fresh.queue.push(...queue);
              ask(fresh, member.kind === "orchestrator" ? retold(p, text) : text);
            }).catch((error) => {
              ctx.complain("A session could not be started again.", error);
              ctx.record(id, { type: "turn-failed", at: clock.now(), role: run.role, why: "Its tool could not start its session again." });
              ctx.changed();
              ctx.team?.ended(id, run.role, "failed");
            }).finally(() => {
              if (!owns) return;
              const meanwhile = opening.get(key) ?? [];
              opening.delete(key);
              const fresh = runs.get(key);
              if (fresh && !fresh.closed && fresh.current !== null) fresh.queue.push(...meanwhile);
              else handOn(id, run.role, meanwhile);
            });
            return;
          }
        }
        ctx.record(id, { type: "turn-failed", at, role: run.role, why: event.why ?? "Its tool stopped before it answered." });
        void ctx.recheck();
        return over(run, "failed");
      }
    }
  }

  // Each tool's usage window and who paid, as its sessions last said.
  const windows = new Map<string, { used: number | null; resetsAt: number | null }>();
  const paidByKey = new Set<string>(); // tools whose last session was charged to an API key, whatever they are signed in with
  function window(provider: string, used: number | null, resetsAt: number | null) { windows.set(provider, { used, resetsAt }); }
  function paid(provider: string, by: string) { if (by === "api-key") paidByKey.add(provider); else if (by === "subscription") paidByKey.delete(provider); }

  function stopTurn(run: Run) {
    if (run.closed || run.current === null) return;
    run.queue = [];
    const close = () => { run.stopping = true; run.session.close(); };
    if (!run.provider.has("interrupt")) return close();
    run.session.interrupt();
    // A tool that does not stop when asked is closed, so a turn that never ends cannot hold the project.
    const text = run.current;
    run.stopTimer ??= clock.after(STOP_MS, () => { run.stopTimer = undefined; if (!run.closed && run.current === text) close(); });
  }

  return {
    runOf, runsOf, livesOf, retire, retireOrMark, refresh, deliver, stopTurn, leadOf,
    pauseProject(id: string) {
      for (const member of projects.get(id)?.mission.team ?? []) opening.delete(keyOf2(id, member.id));
      for (const run of runsOf(id)) {
        if (run.current === null) retire(run);
        else stopTurn(run);
      }
      live.delete(id);
    },
    busy: (id: string, member: string) => { const r = runOf(id, member); return opening.has(keyOf2(id, member)) || (!!r && !r.closed && (r.current !== null || r.queue.length > 0)); },
    windows, paidByKey,
    /** The owner answered what a member's tool asked: once nothing more is asked, it resumes work. */
    answered(run: Run) {
      const now = liveOf(run.project, run.role);
      if (now && run.asked.size === 0) setLive(run.project, run.role, { ...now, doing: "Working" });
    },
    /** Closes every session of a project, owed or not. */
    forget(id: string) {
      for (const run of runsOf(id)) { run.current = null; run.queue = []; retire(run); }
      live.delete(id);
    },
    /** Closes every session. */
    stopAll() { for (const run of [...runs.values()]) retire(run); runs.clear(); live.clear(); },
    /** A tool was signed out or into another account: what was known about the old account no longer holds. */
    switched(provider: string) {
      windows.delete(provider);
      paidByKey.delete(provider);
      for (const run of [...runs.values()]) if (run.provider.id === provider) retireOrMark(run);
    },
  };
}
