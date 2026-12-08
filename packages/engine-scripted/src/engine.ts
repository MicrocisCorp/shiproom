// The scripted engine: an engine that plays a script instead of running agents. It is what the preview and
// demo mode run on, and what tests of everything above the engine port use. It keeps the workspace, lets
// the script answer in its own time (a reply after a second, a review that moves on every few seconds),
// and saves what the owner made.
//
// It touches no platform. The clock, the timers and the storage are handed in, so the same engine runs in
// the app, in another process and in a test where time is moved by hand.
import { accessOf } from "@shiproom/domain";
import type { Engine } from "@shiproom/engine-port";
import { DEFAULT_AUTONOMY, type Command, type Workspace } from "@shiproom/protocol";
import { library } from "@shiproom/role-packs";
import { liveScript } from "./demo/live";
import { models, providers as seedProviders } from "./demo/lumen";
import { demoProjects } from "./demo/projects";
import { looksLikeChange } from "./impact";
import { estimateOf, replyFor, replyTo, shapeOf } from "./judgement";
import { reduce, type Action, type State } from "./reduce";
import { bind, clone, DAY_START, minutesNow, uid, type Runtime } from "./runtime";
import { load, save, type KeyValue } from "./saved";

export interface ScriptedEngineOptions {
  /** The four sample projects, in a sandbox: nothing is read from storage and nothing is saved. */
  demo?: boolean;
  /** Where the owner's projects are kept between launches. Left out, nothing is kept and nothing is said about
   *  it: an app whose storage may be refused should hand in one that throws, so the owner is told. */
  storage?: KeyValue;
  /** The time in milliseconds. Left out, the real time. */
  now?: () => number;
  /** Runs `fn` once, `ms` from now, and returns the way to call it off. Left out, nothing the script does later ever happens. */
  schedule?: (ms: number, fn: () => void) => () => void;
}

export interface ScriptedEngine extends Engine {
  /** Writes what the owner made now, without waiting. Call it as the window goes away. */
  flush(): void;
  /** Calls off everything still to happen. The engine stays readable and does nothing more by itself. */
  stop(): void;
}

const SAVE_FAILED = "Shiproom couldn't save your projects on this computer. Changes may be gone after it closes.";

// The script's pacing, in milliseconds.
const REPLY = 900, DISCUSS = 1100, DRAFT = 4200, RESUME = 2400, IMPACT = 2400, NOTE_FIX = 5000, PROVIDER_FIX = 2600;
const REVIEW_TICK = 3500, MERGE = 8000, LIVE_FIRST = 6000, LIVE_EVERY = 20000, SAVE_AFTER = 250;

export function createScriptedEngine(options: ScriptedEngineOptions = {}): ScriptedEngine {
  const demo = !!options.demo;
  const storage = demo ? undefined : options.storage;
  const now = options.now ?? Date.now;
  const schedule = options.schedule ?? (() => () => {});

  // Outside demo mode the projects the owner created come back, with the settings they changed.
  const { workspace: saved, problem } = storage ? load(storage) : { workspace: null, problem: null };
  const missions = demo ? [] : (saved?.missions ?? []).map((m) => (m.proposal && !m.estimate ? { ...m, estimate: estimateOf(m.proposal) } : m));
  const rt: Runtime = {
    now, opened: now(), clockBase: saved ? Math.max(DAY_START, saved.clock) : DAY_START,
    // New entries are numbered after everything restored, so they sort after it.
    seq: 1 + Math.max(0, ...missions.flatMap((m) => [...m.events, ...m.planLog, ...m.decisions].map((x) => x.seq ?? 0))),
  };
  bind(rt);
  let state: State = {
    missions: demo ? demoProjects() : missions,
    open: "",
    // Saved choices are laid over the defaults, so a rule added in a later version still appears.
    autonomy: { ...DEFAULT_AUTONOMY, ...Object.fromEntries(Object.entries(saved?.autonomy ?? {}).filter(([k]) => Object.hasOwn(DEFAULT_AUTONOMY, k))) },
    templates: saved?.templates.length ? saved.templates.map((t) => ({ ...t, authority: accessOf(t.kind) })) : clone(library),
    providers: clone(seedProviders),
    notice: problem ? { id: 1, text: problem } : null,
  };
  state.open = state.missions.find((m) => m.meta.id === saved?.currentId)?.meta.id ?? state.missions[0]?.meta.id ?? "";

  const fixed = { models: clone(models), demo, scripted: true, runsTeam: true };
  let workspace: Workspace = { ...state, ...fixed };
  const listeners = new Set<() => void>();
  const pending = new Set<() => void>();
  let stopped = false;

  // Everything the script does later goes through here, so stopping the engine calls all of it off.
  const later = (ms: number, fn: () => void) => {
    if (stopped) return () => {};
    const cancel = schedule(ms, () => { pending.delete(cancel); if (!stopped) fn(); });
    pending.add(cancel);
    return () => { cancel(); pending.delete(cancel); };
  };

  // ---------- saving ----------
  let unsaved: (() => void) | null = null;
  let saveFailed = false;
  const write = () => {
    unsaved?.(); unsaved = null;
    if (!storage) return;
    bind(rt);
    const ok = save(storage, { missions: state.missions, currentId: state.open, autonomy: state.autonomy, templates: state.templates, clock: minutesNow() });
    const tell = !ok && !saveFailed;
    saveFailed = !ok;
    // If it can't be written the owner is told once, not left to find out at the next launch.
    if (tell) apply({ type: "notice", text: SAVE_FAILED });
  };

  // ---------- one step ----------
  function apply(a: Action) {
    bind(rt);
    const before = state;
    state = reduce(state, a);
    if (state === before) return;
    workspace = { ...state, ...fixed };
    // Every change to a project or a saved setting is written shortly after it happens.
    const kept = state.missions !== before.missions || state.open !== before.open || state.autonomy !== before.autonomy || state.templates !== before.templates;
    if (storage && kept && !unsaved) unsaved = later(SAVE_AFTER, write);
    mergeWhatIsReady();
    for (const listener of [...listeners]) listener();
  }

  // ---------- what the script does by itself ----------
  // Nothing moves until the owner is looking, so the sample projects' work is live when it is first seen.
  let present = false;
  let reviewing: (() => void) | null = null;
  const merging = new Set<string>();
  // The Project Lead merges a change by itself once every check is met; the owner only watches.
  function mergeWhatIsReady() {
    if (!present) return;
    for (const m of state.missions) for (const c of m.changeSets) {
      const key = `${m.meta.id}\n${c.id}`;
      if (c.state !== "ready" || merging.has(key)) continue;
      merging.add(key);
      later(MERGE, () => apply({ type: "merge", mission: m.meta.id, csId: c.id }));
    }
  }
  // Reviews move on by themselves, one check every few seconds, the way reviewers report back.
  const reviewTick = () => {
    reviewing = later(REVIEW_TICK, reviewTick);
    for (const m of state.missions) if (Object.keys(m.reviews).length) apply({ type: "review-tick", mission: m.meta.id });
  };
  // The Project Lead checks every agent, the plan and the deadline on a cycle while the owner is on the
  // Briefing; what it finds lands there. Each project's script is told once.
  const told = new Map<string, number>();
  let watching: (() => void) | null = null;
  const liveCheck = (project: string) => {
    watching = later(LIVE_EVERY, () => liveCheck(project));
    const m = state.missions.find((x) => x.meta.id === project);
    const at = told.get(project) ?? 0;
    const next = liveScript[project]?.[at];
    if (!m || m.phase !== "active" || m.paused || !next) return;
    told.set(project, at + 1);
    apply({ type: "live-update", mission: project, from: next.from, text: next.text });
  };
  const arrive = (project: string, onBriefing: boolean) => {
    if (!present) { present = true; reviewing = later(REVIEW_TICK, reviewTick); mergeWhatIsReady(); }
    watching?.(); watching = onBriefing ? later(LIVE_FIRST, () => liveCheck(project)) : null;
  };
  const leave = () => { present = false; reviewing?.(); reviewing = null; watching?.(); watching = null; };

  // The owner said something to the Project Lead, which decides what it is. SCRIPT: the real Project Lead
  // reads it and answers in its own words (judgement.ts).
  function hear(c: Extract<Command, { type: "say" }>) {
    const m = state.missions.find((x) => x.meta.id === c.project);
    if (!m) return;
    const { project: mission, text } = c;
    const files = c.attachments ?? [];
    const attachments = files.length ? files : undefined;
    const reply = (words: string) => later(REPLY, () => apply({ type: "say-reply", mission, text: words }));
    if (m.phase === "ready") {
      // The first thing the owner says becomes the first piece of work. Too little to size gets one question back.
      if (text.trim().split(/\s+/).length < 4) {
        apply({ type: "said", mission, text, attachments });
        reply("Tell me a little more: what should be different when it's done? A sentence or two is enough for me to size it.");
      } else {
        apply({ type: "request-work", mission, text, attachments });
        later(DRAFT, () => apply({ type: "plan-drafted", mission, shape: shapeOf(text, !!m.fresh) }));
      }
    } else if (files.length && !looksLikeChange(text)) {
      apply({ type: "said", mission, text, attachments });
      const imgs = files.filter((f) => f.type.startsWith("image/")).length;
      const refs = files.filter((f) => f.projectPath).map((f) => f.projectPath!);
      const other = files.length - imgs - refs.length;
      const parts = [imgs && `${imgs} image${imgs > 1 ? "s" : ""}`, other && `${other} file${other > 1 ? "s" : ""}`, refs.length && refs.join(", ")].filter(Boolean).join(", ");
      const them = files.length > 1 ? "them" : "it";
      reply(`Got ${parts}. I've read ${them} and shared ${them} with the agents who need ${them}. ${text ? "Working out what you'd like done; I'll check the impact before anyone acts." : "What would you like done with it?"}`);
    } else if (m.phase === "active" && looksLikeChange(text)) {
      const id = `imp-${uid()}`;
      apply({ type: "impact-request", mission, id, text, attachments });
      later(IMPACT, () => apply({ type: "impact-ready", mission, id }));
    } else {
      apply({ type: "said", mission, text, attachments });
      reply(replyTo(text, m));
    }
  }

  // Work that was in flight when the app closed is picked up again, so nothing is left waiting forever: a
  // request the Project Lead was still sizing, and an impact check that had not come back.
  if (!demo) for (const m of state.missions) {
    if (m.phase === "drafting") later(RESUME, () => apply({ type: "plan-drafted", mission: m.meta.id, shape: shapeOf(m.meta.goal, !!m.fresh) }));
    for (const x of m.impacts) if (x.status === "assessing") later(RESUME, () => apply({ type: "impact-ready", mission: m.meta.id, id: x.id }));
  }

  return {
    snapshot: () => workspace,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    send(c) {
      if (stopped) return;
      switch (c.type) {
        case "look-away": return leave();
        case "look":
          if (!state.missions.some((m) => m.meta.id === c.project)) return; // a project that is gone cannot be looked at
          apply(c);
          return arrive(c.project, c.view === "briefing");
        case "say": return hear(c);
        case "discuss": {
          const d = state.missions.find((m) => m.meta.id === c.project)?.decisions.find((x) => x.id === c.id);
          apply(c);
          if (d) later(DISCUSS, () => apply({ type: "discuss-reply", mission: c.project, id: c.id, text: replyFor(d, c.text) }));
          return;
        }
        case "note-act":
          apply(c);
          if (c.act === "apply") later(NOTE_FIX, () => apply({ type: "note-fixed", mission: c.project, csId: c.csId, path: c.path, line: c.line, role: c.role }));
          return;
        case "provider-fix": {
          const p = state.providers.find((x) => x.id === c.id);
          if (!p || p.fixing || p.status === "ready") return;
          apply(c);
          const done = p.status === "update" ? `${p.name} updated from ${p.version} to ${p.latest}. Agents on it can run again.` : p.status === "missing" ? `${p.name} installed and ready.` : `${p.name} signed in.`;
          later(PROVIDER_FIX, () => { apply({ type: "provider-fixed", id: c.id }); apply({ type: "notice", text: done }); });
          return;
        }
        default: return apply(c);
      }
    },
    flush: write,
    stop() {
      if (stopped) return;
      // What has changed and not been written yet is written first: stopping never loses the last change.
      if (unsaved) write();
      stopped = true;
      for (const cancel of [...pending]) cancel();
      pending.clear();
    },
  };
}
