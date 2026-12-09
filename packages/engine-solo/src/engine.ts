// The public engine: the owner talks with the Project Lead through the tool they installed and signed in to,
// and every other member runs the same way, through its own tool. Nothing here knows which vendor that is (it
// asks a provider) or where anything is kept (it asks the host). Its state is the log: every command and
// everything an agent does becomes a fact that is written down, and the workspace the screens are shown is
// worked out from the facts.
//
// Who is handed what is not decided here. Without a team engine only the Project Lead runs, and the commands
// about plans, decisions and reviews change nothing. With one (record 0008), it is told what each member did
// and answers with facts and messages, through the team port.
import { NEW_PROJECT_PERMISSION, type AgentTemplate } from "@shiproom/domain";
import type { Engine } from "@shiproom/engine-port";
import type { Clock, LogStore, SessionWorktrees, ToolServer } from "@shiproom/host-port";
import { begin, clockTime, fold, isFact, isSetting, memberOf, setting, step, withLive, type Fact, type Member, type Project, type Setting, type Settings } from "@shiproom/log";
import { validAnswers, cliModelId, DEFAULT_AUTONOMY, readCall, type Attachment, type Command, type Notice, type Provider, type ToolName, type Workspace } from "@shiproom/protocol";
import type { AgentProvider } from "@shiproom/provider-port";
import { library } from "@shiproom/role-packs";
import type { Conductor, Crew } from "@shiproom/team-port";
import { members } from "./members";

export interface SoloOptions {
  worktrees?: SessionWorktrees;
  backgroundProviderCheck?: boolean;
  providers: AgentProvider[];
  teamAllowed?: () => Promise<boolean>;
  logs: LogStore;
  clock: Clock;
  /** Told about what went wrong that was not the owner's doing: a log that could not be written or read, a tool that broke. */
  onError?: (what: string, error?: unknown) => void;
  /** A new id. Left out, a random one. */
  id?: () => string;
  /** The team engine, and where members' Shiproom tools are served. Left out, only the Project Lead runs. */
  team?: { conductor: Conductor; tools: ToolServer };
}

export interface SoloEngine extends Engine {
  projectFolder(id: string): string | undefined;
  /** Ends every session and resolves once everything that happened is written down. */
  stop(): Promise<void>;
  /**
   * Looks again at what is installed and who is signed in: the owner may have installed a tool, signed in,
   * signed out or switched accounts in a terminal. Called when the owner comes back to the window; calls
   * close together are one look.
   */
  recheck(force?: boolean): Promise<void>;
}

const SETTINGS_LOG = "workspace";
const RECHECK_MS = 3000; // a look more recent than this is fresh enough
const PROJECT_LOG = "project-";
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/;
const ABSOLUTE = /^(\/|[A-Za-z]:[\\/])/;
const SOFT_MS = 50; // an answer being written is shown this often, not at every word
const SAVE_FAILED = "Shiproom couldn't save this conversation on this computer. It may be gone after the app closes.";

export async function createSoloEngine(options: SoloOptions): Promise<SoloEngine> {
  const { providers, logs, clock, team } = options;
  const complain = options.onError ?? (() => {});
  const newId = options.id ?? (() => Math.random().toString(36).slice(2, 10));

  const projects = new Map<string, Project>();
  const defaults = new Map<string, Member[]>();
  const creating = new Set<string>();
  const jobs = new Set<string>();
  const reviews = new Map<string, Awaited<ReturnType<SessionWorktrees["review"]>>>();
  const listeners = new Set<() => void>();
  const writes = new Set<Promise<void>>();
  let settings: Settings = { autonomy: { ...DEFAULT_AUTONOMY }, templates: library, open: "" };
  let detected: Provider[] = [];
  let notice: Notice | null = null;
  let notices = 0;
  let snapshot: Workspace | null = null;
  let soft: (() => void) | null = null;
  let stopped = false;

  // ---------- what the screens are shown ----------
  const order = () => [...projects.values()].sort((a, b) => b.createdAt - a.createdAt);
  function build(): Workspace {
    const list = order();
    return {
      sessionJobs: [...jobs],
      sessionsEnabled: !!options.worktrees,
      missions: list.map(p => ({ sessionReview: reviews.get(p.id), ...crewOf.livesOf(p.id).reduce(withLive, p.mission), hasRunningAgents: p.mission.team.some(r => crewOf.busy(p.id, r.id)) })),
      open: projects.has(settings.open) ? settings.open : list[0]?.id ?? "",
      teamSpeed: settings.teamSpeed,
      providerModes: settings.providerModes,
      autonomy: settings.autonomy,
      templates: settings.templates.map(t => ({ ...t, model: cliModelId(t.provider, t.model) })),
      providers: detected.map((d) => {
        const w = crewOf.windows.get(d.id);
        const key = crewOf.paidByKey.has(d.id);
        return { ...d, account: key ? "API key" : d.account, plan: key ? "" : d.plan, usage: w?.used ?? d.usage, windowResets: w?.resetsAt ? `resets ${resets(w.resetsAt)}` : d.windowResets };
      }),
      models: providers.flatMap((p) => p.models),
      notice, demo: false, scripted: false, runsTeam: !!team,
    };
  }
  const resets = (at: number) => (at - clock.now() < 20 * 3_600_000 ? clockTime(at) : new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" }));
  function changed() {
    soft?.(); soft = null;
    snapshot = null;
    for (const listener of [...listeners]) listener();
  }
  const changedSoon = () => { soft ??= clock.after(SOFT_MS, () => { soft = null; changed(); }); };
  const tell = (text: string) => { notice = { id: ++notices, text }; changed(); };

  // ---------- the log ----------
  function keep(log: string, entry: Fact | Setting) {
    const write = logs.append(log, [entry]).catch((error) => { complain(`The log "${log}" could not be written.`, error); if (notice?.text !== SAVE_FAILED) tell(SAVE_FAILED); });
    writes.add(write);
    void write.finally(() => writes.delete(write));
  }
  /** Something happened in a project: it is written down, and the project is what its facts now say. */
  function record(id: string, fact: Fact) {
    const p = projects.get(id);
    if (!p) return;
    projects.set(id, step(p, fact));
    keep(PROJECT_LOG + id, fact);
    if (!stopped && team && (p.mission.reviewMode === "continuous" || fact.type === "review-mode-set")) team.conductor.observed?.(crew(id), fact);
  }
  function set(s: Setting) {
    const next = setting(settings, s);
    if (next === settings) return;
    settings = next;
    keep(SETTINGS_LOG, s);
    changed();
  }

  // ---------- the tools on this machine ----------
  // Who a tool is signed in as. When it changes, what was known about the old account no longer holds.
  const signIn = (d: Provider | undefined) => (d ? [d.status, d.account, d.plan, d.who ?? ""].join("|") : "");
  let looking: Promise<void> | null = null;
  let lookedAt = -Infinity;
  function detect(): Promise<void> {
    looking ??= (async () => {
      await Promise.all(providers.map(async provider => {
        const result = await provider.detect().catch((error): Provider => {
          complain(`Could not tell whether ${provider.id} is installed.`, error);
          return { id: provider.id, name: provider.id, cli: provider.id, version: "", account: "", plan: "", signedIn: false, usage: null, windowResets: "", status: "missing" };
        });
        if (stopped) return;
        const previous = detected.find(p => p.id === result.id);
        if (previous && signIn(previous) !== signIn(result)) crewOf.switched(result.id);
        const byId = new Map(detected.map(p => [p.id, p]));
        byId.set(result.id, result);
        detected = providers.flatMap(p => byId.get(p.id) ?? []);
        changed();
      }));
      lookedAt = clock.now();
    })().finally(() => { looking = null; });
    return looking;
  }
  // The tools this version runs, by name, as the owner knows them.
  const toolNames = (and: string) => { const n = providers.map((x) => detected.find((d) => d.id === x.id)?.name ?? x.id); return n.length < 2 ? n.join("") : `${n.slice(0, -1).join(", ")}${and}${n.at(-1)}`; };
  const recheck = (force = false) => force ? (looking ?? Promise.resolve()).then(detect) : (looking ?? (clock.now() - lookedAt < RECHECK_MS ? Promise.resolve() : detect()));

  // ---------- the team engine's view of a project ----------
  function crew(id: string): Crew {
    let last = projects.get(id)!;
    return {
      project: () => (last = projects.get(id) ?? last),
      record: (fact) => { if (stopped) return; record(id, fact); changed(); },
      tell: (member, text, folder) => {
        const p = projects.get(id);
        // A paused project hands nothing over; when it is resumed, the team engine picks up from its facts.
        if (stopped || !p || p.mission.paused) return;
        record(id, { type: "told", at: clock.now(), role: member, text });
        changed();
        void crewOf.deliver(id, member, text, folder).catch((error) => complain("A message could not be handed to a member of the team.", error));
      },
      busy: (member) => crewOf.busy(id, member),
      release: (member) => { const run = crewOf.runOf(id, member); if (run) crewOf.retireOrMark(run); },
      notice: (text) => { if (!stopped) tell(text); },
      now: () => clock.now(),
      complain,
    };
  }
  /** What a member asked of its Shiproom tools: checked against the tool, then handed to the team engine. */
  async function called(id: string, member: string, name: string, input: unknown) {
    const p = projects.get(id);
    const role = p?.mission.team.find((r) => r.id === member);
    if (!team || !p || !role || stopped) return { text: "This project is no longer open in Shiproom.", error: true };
    if (!team.conductor.tools(p, role).includes(name as ToolName)) return { text: `${name} is not one of your tools at this point. Say what you wanted to do in your answer instead.`, error: true };
    if (p.mission.paused) return { text: "Project work is paused.", error: true };
    const read = readCall(name, input);
    if ("wrong" in read) return { text: `Nothing was recorded: ${read.wrong} Call it again with that put right.`, error: true };
    return team.conductor.called(crew(id), member, read.call);
  }

  const crewOf = members({
    teamSpeed: () => settings.teamSpeed,
    providerModes: () => settings.providerModes,
    teamAllowed: team && options.teamAllowed,
    providers, clock, projects, record, changed, changedSoon, complain, toolNames,
    detected: () => detected, detect, recheck, stopped: () => stopped,
    team: team && {
      server: team.tools,
      tools: (p, member) => p.mission.sessionParent && !p.mission.checkout ? [] : team.conductor.tools(p, member),
      call: called,
      ended: (id, member, how) => { if (!stopped && projects.has(id)) team.conductor.ended(crew(id), member, how); },
    },
  });
  const { leadOf } = crewOf;
  /** The team engine carries on with what was in flight in a project. */
  const resume = (id: string, why: "started" | "unpaused") => { if (team && projects.has(id) && !projects.get(id)!.mission.paused && !projects.get(id)!.mission.archived) team.conductor.resume(crew(id), why); };

  // ---------- talking with the Project Lead ----------
  function say(id: string, text: string, attachments: Attachment[] = []) {
    const p = projects.get(id);
    const lead = p && leadOf(p);
    if (!p || !lead) return;
    const pointed = attachments.map(a => a.projectPath).filter((path): path is string => !!path);
    const words = text.trim();
    const inline = attachments.filter(a => typeof a.content === "string");
    if (attachments.length > pointed.length + inline.length) return tell("A file attachment could not be read. Attach the file again before sending.");
    if (!words && !attachments.length) return;
    const wasPaused = !!p.mission.paused;
    if (wasPaused) record(id, { type: "paused", at: clock.now(), paused: false });
    const kept = attachments.map((a) => ({ id: a.id, name: a.name, type: a.type, size: a.size, projectPath: a.projectPath }));
    const requestId = `you-${newId()}`;
    record(id, { type: "owner-said", at: clock.now(), id: requestId, text: words, attachments: kept.length ? kept : undefined });
    changed();
    // What the team did since the Project Lead last heard comes first, so it answers knowing it.
    const news = team?.conductor.news(crew(id));
    const owner = [words, ...inline.map(a => `Attached file ${JSON.stringify(a.name)}:\n${a.content}`), pointed.length ? `The owner points you to: ${pointed.join(", ")}` : ""].filter(Boolean).join("\n\n");
    const prompt = news ? `${news}\n\nThe owner says:\n\n${owner}` : owner;
    void crewOf.deliver(id, lead.id, team ? `Briefing message ID: ${requestId}\n\n${prompt}` : prompt).catch((error) => complain("A message could not be handed to the Project Lead.", error));
    if (wasPaused) resume(id, "unpaused");
  }

  function sessionJob(id: string, work: () => Promise<void>) {
    if (jobs.has(id)) return;
    jobs.add(id);
    changed();
    const job = work().catch(error => tell(error instanceof Error ? error.message : String(error))).finally(() => {
      jobs.delete(id);
      writes.delete(job);
      changed();
    });
    writes.add(job);
  }

  // ---------- commands ----------
  function send(c: Command): void {
    if (stopped) return;
    if ("project" in c && projects.get(c.project)?.mission.archived &&
      !["look", "rename-session", "archive-session", "create-session", "review-session", "integrate-session"].includes(c.type))
      return tell("Restore this session to continue working in it.");
    const active = "project" in c ? projects.get(c.project)?.mission : undefined;
    if (active?.sessionParent && !active.checkout) {
      if (c.type === "say" && jobs.has(active.meta.id)) return tell("Wait for the coding workspace to open before sending.");
      if (c.type === "set-permission" && c.level !== "read") return tell("Enable coding to give this session write access.");
    }
    switch (c.type) {
      case "look": {
        const p = projects.get(c.project);
        if (!p) return;
        if (p.mission.unseen.includes(c.view)) {
          record(c.project, { type: "view-read", at: clock.now(), view: c.view });
          changed();
        }
        set({ type: "opened", at: clock.now(), id: c.project });
        return;
      }
      case "look-away": return;
      case "say": return say(c.project, c.text, c.attachments);
      case "pause-team": {
        const p = projects.get(c.project);
        if (!p) return;
        const pausing = c.paused ?? !p.mission.paused;
        if (pausing === !!p.mission.paused) return;
        record(c.project, { type: "paused", at: clock.now(), paused: pausing });
        if (pausing) crewOf.pauseProject(c.project);
        changed();
        if (!pausing) resume(c.project, "unpaused");
        return;
      }
      // Stops what the member is doing. A member that is not doing anything has nothing to stop.
      case "agent-pause": { const run = crewOf.runOf(c.project, c.roleId); if (run) crewOf.stopTurn(run); return; }
      case "set-review-mode": {
        const p = projects.get(c.project);
        if (!team || !p || (p.mission.reviewMode ?? "handoff") === c.mode) return;
        record(c.project, { type: "review-mode-set", at: clock.now(), mode: c.mode });
        return changed();
      }
      case "set-permission": {
        const p = projects.get(c.project);
        if (!p || (p.mission.permission ?? "read") === c.level) return;
        record(c.project, { type: "permission-set", at: clock.now(), level: c.level });
        crewOf.refresh(c.project); // from their next message the sessions run at the new level
        return changed();
      }
      case "answer-permission": {
        // Only what a tool is still waiting on is answered: an answer to anything else changes nothing.
        const run = crewOf.runsOf(c.project).find((r) => !r.closed && r.asked.has(c.request));
        if (!run) return;
        const approval = projects.get(c.project)?.mission.events.find(e => e.approval?.request === c.request)?.approval;
        if (!approval || approval.state !== "waiting") return;
        if (approval.questions && c.allow && !validAnswers(approval.questions, c.answers)) return;
        const wireId = run.asked.get(c.request)!;
        run.asked.delete(c.request);
        const remember = !!c.remember && approval.canRemember;
        run.session.answer(wireId, c.allow, c.allow ? undefined : "The owner said no.", remember, approval.questions && c.allow ? c.answers : undefined);
        record(c.project, { type: "permission-answered", at: clock.now(), request: c.request, allowed: c.allow, remember, answers: c.allow && approval.questions ? c.answers?.map((row, i) => approval.questions![i].secret ? [] : row) : undefined });
        crewOf.answered(run);
        return changed();
      }
      case "add-role": {
        const p = projects.get(c.project);
        if (!p || c.template.kind === "orchestrator") return; // a team has one Project Lead
        record(c.project, { type: "member-set", at: clock.now(), member: memberOf({ ...c.template, id: `${c.template.id}-${newId()}`, templateId: c.template.id, reasoning: c.template.reasoning }) });
        crewOf.refresh(c.project); // the members are told who is on their team
        return changed();
      }
      case "upsert-role": {
        const p = projects.get(c.project);
        const was = p?.mission.team.find((r) => r.id === c.role.id);
        if (!p || (was ? was.kind !== c.role.kind : c.role.kind === "orchestrator")) return; // a member's part of the team is not edited
        record(c.project, { type: "member-set", at: clock.now(), member: memberOf(c.role) });
        crewOf.refresh(c.project);
        return changed();
      }
      case "remove-role": {
        const r = projects.get(c.project)?.mission.team.find((x) => x.id === c.roleId);
        if (!r || r.kind === "orchestrator") return;
        const run = crewOf.runOf(c.project, c.roleId);
        if (run) { crewOf.stopTurn(run); crewOf.retireOrMark(run); }
        record(c.project, { type: "member-removed", at: clock.now(), role: c.roleId });
        crewOf.refresh(c.project);
        team?.conductor.command(crew(c.project), c); // what the member had in hand goes on without it
        return changed();
      }
      case "create-session": {
        const host = options.worktrees;
        const parent = projects.get(c.project);
        if (!host || !parent || parent.mission.sessionParent || !ID.test(c.id) || projects.has(c.id) || creating.has(c.id)) return;
        return sessionJob(parent.id, async () => {
          creating.add(c.id);
          try {
            const created = await host.create(parent.folder, c.id).catch(error => {
              complain("The chat opened without a coding checkout.", error);
              return null;
            });
            const folder = created?.folder ?? parent.folder;
            const checkout = created ? { parent: parent.id, branch: created.branch, baseBranch: created.baseBranch, baseCommit: created.baseCommit, repository: created.repository } : undefined;
            const fact: Extract<Fact, { type: "created" }> = {
              type: "created", at: clock.now(), id: c.id, name: parent.mission.meta.name, repo: folder, folder,
              parent: parent.id, checkout, fresh: false, team: defaults.get(parent.id)!, permission: checkout ? NEW_PROJECT_PERMISSION : "read",
            };
            await logs.append(PROJECT_LOG + c.id, [fact]);
            projects.set(c.id, begin(fact));
            set({ type: "opened", at: clock.now(), id: c.id });
          } finally { creating.delete(c.id); }
        });
      }
      case "enable-session-coding": {
        const p = projects.get(c.project);
        const root = p?.mission.sessionParent && projects.get(p.mission.sessionParent);
        const host = options.worktrees;
        if (!p || !root || !host || p.mission.checkout) return;
        if (p.mission.team.some(r => crewOf.busy(p.id, r.id))) return tell("Wait for the current reply before enabling coding.");
        return sessionJob(p.id, async () => {
          const created = await host.create(root.folder, p.id, true);
          if (!created) return;
          const { folder, ...refs } = created;
          crewOf.forget(p.id);
          record(p.id, { type: "session-checkout", at: clock.now(), folder, checkout: { parent: root.id, ...refs }, permission: NEW_PROJECT_PERMISSION });
        });
      }
      case "rename-session": {
        const title = c.title.trim().slice(0, 120);
        if (title) record(c.project, { type: "session-named", at: clock.now(), title });
        return changed();
      }
      case "archive-session": {
        const p = projects.get(c.project);
        if (!p || jobs.has(c.project) || p.mission.team.some(r => crewOf.busy(p.id, r.id))) return tell("Stop active work before archiving this session.");
        record(c.project, { type: "session-archived", at: clock.now(), archived: c.archived });
        return changed();
      }
      case "review-session":
      case "integrate-session": {
        const p = projects.get(c.project);
        const checkout = p?.mission.checkout;
        const host = options.worktrees;
        const root = checkout && projects.get(checkout.parent);
        if (!host || !p || !checkout || !root) return;
        return sessionJob(p.id, async () => {
          if (c.type === "review-session") {
            reviews.delete(p.id);
            reviews.set(p.id, await host.review(p.folder, checkout, p.work.approved?.branch));
          } else {
            const review = reviews.get(p.id);
            if (!review || review.dirty || review.head !== c.head) throw new Error("Review the committed session changes before integrating.");
            await host.integrate(root.folder, p.folder, checkout, c.head, p.work.approved?.branch);
            reviews.delete(p.id);
            tell("Integrated session changes into " + checkout.baseBranch + ".");
          }
        });
      }
      case "create-mission": {
        if (projects.has(c.id) || creating.has(c.id)) return; // the same command arriving twice makes one project
        if (!ID.test(c.id)) throw new Error(`Not a project's id: ${JSON.stringify(c.id)}`);
        if (!ABSOLUTE.test(c.folder)) throw new Error("A project needs the folder it is in.");
        const lead = c.team.find((t) => t.kind === "orchestrator") ?? library.find((t) => t.kind === "orchestrator")!;
        const members: Member[] = [lead, ...c.team.filter((t) => t.kind !== "orchestrator")].map((t: AgentTemplate & { reasoning?: string }, i) =>
          memberOf({ ...t, id: i === 0 ? "orchestrator" : `${t.id}-${newId()}`, templateId: t.id, reasoning: t.reasoning }));
        const fact: Fact = { type: "created", at: clock.now(), id: c.id, name: c.name, repo: c.repo, folder: c.folder, fresh: c.fresh, team: members, permission: NEW_PROJECT_PERMISSION };
        defaults.set(c.id, members);
        projects.set(c.id, begin(fact as Extract<Fact, { type: "created" }>));
        keep(PROJECT_LOG + c.id, fact);
        settings = { ...settings, open: "" }; // so that opening it is written down even if it was the last one looked at
        return set({ type: "opened", at: clock.now(), id: c.id });
      }
      // Takes the project off Shiproom's list and forgets its conversation. The folder and everything in it stay
      // as they are, the team's branches included; only the worktrees Shiproom made for it outside it go.
      case "remove-mission": {
        if (!projects.has(c.id)) return;
        if (jobs.has(c.id) || [...projects.values()].some(p => p.mission.sessionParent === c.id)) return tell("Remove this project's sessions first.");
        defaults.delete(c.id);
        reviews.delete(c.id);
        const gone = team ? crew(c.id) : null;
        crewOf.forget(c.id);
        projects.delete(c.id);
        const removed = Promise.all([...writes])
          .then(() => gone && team!.conductor.removed(gone).catch((error) => complain("A removed project's worktrees could not all be cleared away.", error)))
          .then(() => logs.remove(PROJECT_LOG + c.id))
          .catch((error) => complain("A removed project's log could not be deleted.", error));
        writes.add(removed);
        void removed.finally(() => writes.delete(removed));
        return changed();
      }
      case "team-speed":
      case "provider-mode":
        set({ ...c, at: clock.now() });
        for (const id of projects.keys()) crewOf.refresh(id);
        return;
      case "autonomy": return set({ type: "autonomy", at: clock.now(), what: c.what, rule: c.rule });
      case "upsert-template": return set({ type: "template-set", at: clock.now(), template: c.template });
      case "remove-template": return set({ type: "template-removed", at: clock.now(), id: c.id });
      // Shiproom never installs, updates or signs in for the owner: it looks again once they have.
      case "provider-fix": void detect(); return;
      case "add-provider": return tell(`Shiproom finds ${toolNames(" and ")} on this computer by itself: once one is installed, it shows here.`);
      // Plans, decisions and reviews belong to the team engine. Without one they change nothing.
      default: {
        const id = "project" in c && typeof c.project === "string" ? c.project : null;
        if (team && id && projects.has(id) && !(active?.sessionParent && !active.checkout)) team.conductor.command(crew(id), c);
        return;
      }
    }
  }

  // ---------- starting: what was written down, and what is installed ----------
  const firstCheck = detect();
  const names = await logs.list();
  const read = async (name: string) => {
    const { entries, unreadable } = await logs.read(name);
    if (unreadable) complain(`${unreadable} line${unreadable === 1 ? "" : "s"} of the log "${name}" could not be read and were left out.`);
    return entries;
  };
  if (names.includes(SETTINGS_LOG)) settings = (await read(SETTINGS_LOG)).filter(isSetting).reduce(setting, settings);
  for (const name of names.filter((n) => n.startsWith(PROJECT_LOG))) {
    const entries = await read(name);
    const facts = entries.filter(isFact);
    if (facts.length < entries.length) complain(`${entries.length - facts.length} entr${entries.length - facts.length === 1 ? "y" : "ies"} of the log "${name}" were not facts this version knows and were left out.`);
    const p = fold(facts);
    if (!p || PROJECT_LOG + p.id !== name) { complain(`The log "${name}" does not describe a project and was left alone.`); continue; }
    const created = facts.find(f => f.type === "created");
    if (created && !p.mission.sessionParent) defaults.set(p.id, created.team);
    projects.set(p.id, p);
    const cut = cutOff(facts, p, clock.now());
    if (cut) record(p.id, cut);
    // Provider replies go to a live CLI process. A resumed session issues its own requests.
    for (const { approval } of projects.get(p.id)!.mission.events) {
      if (approval?.state === "waiting") record(p.id, { type: "request-expired", at: clock.now(), request: approval.request });
    }
  }
  // What the team was doing when Shiproom closed is picked up again, in every project that is not paused.
  const resumeSaved = () => {
    if (stopped) return;
    for (const id of projects.keys()) {
      try { resume(id, "started"); } catch (error) { complain("A project's team could not carry on where it was.", error); }
    }
  };
  if (options.backgroundProviderCheck) void firstCheck.then(resumeSaved).catch(error => complain("Provider discovery failed.", error));
  else { await firstCheck; resumeSaved(); }

  return {
    projectFolder: id => projects.get(id)?.folder,
    snapshot: () => (snapshot ??= build()),
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    send,
    recheck,
    async stop() {
      if (stopped) return;
      stopped = true;
      soft?.();
      crewOf.stopAll();
      listeners.clear();
      while (writes.size) await Promise.all([...writes]);
    },
  };
}

// A log that ends with something the owner said and no end to the Project Lead's turn was cut off: the app was
// closed, or the power went, before it answered. That is said in the log, once, so the owner is not left
// looking at a message nobody is answering. Other members' turns are the team engine's to pick up.
function cutOff(facts: Fact[], p: Project, at: number): Fact | null {
  const lead = p.mission.team.find((r) => r.kind === "orchestrator");
  if (!lead) return null;
  // Each message is owed one end of a turn; one said while another was being answered waits its turn.
  let owed = 0;
  for (const f of facts) {
    if (f.type === "owner-said") owed++;
    else if ((f.type === "turn-finished" || f.type === "turn-failed") && f.role === lead.id && owed > 0) owed--;
  }
  return owed > 0 ? { type: "turn-failed", at, role: lead.id, why: "Shiproom was closed before this was answered. Send it again to carry on." } : null;
}
