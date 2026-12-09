// A project as the screens are shown it, worked out from its facts. `step` takes a project and the next fact
// and returns the project after it; nothing is ever edited in place, and the same facts always give the same
// project. What is only true while a tool is running (an answer half written) is not a fact yet: `withLive`
// lays it over the project for the screens and it is gone when the turn ends.
import { accessOf, type Permission, type ProviderId } from "@shiproom/domain";
import { cliModelId, modelName, PERMISSION_NAME, tokensOf, type Approval, type FeedItem, type MissionState, type PaidBy, type Role, type TermLine } from "@shiproom/protocol";
import type { Fact, Member } from "./facts";
import { isTeamFact, NO_WORK, teamStep, type Work } from "./team";

export interface Project {
  id: string;
  /** Where the project is on this machine. */
  folder: string;
  createdAt: number;
  mission: MissionState;
  /** Each member's last session with its vendor's tool, to carry on from so it remembers the conversation. */
  sessions: Record<string, { id: string; model: string; paidBy: PaidBy; provider: ProviderId; level?: Permission; codeMode?: "on" | "off"; folder?: string }>;
  /** The team's work, where a team runs: what it was asked for, and where each task stands. */
  work: Work;
}

/** What a member is doing right now, while its tool runs. */
export interface Live {
  role: string;
  /** What it is doing, in a few words. */
  doing: string;
  /** The answer it is writing, as far as it has got. */
  writing?: { message: string; text: string; at: number };
  /** The tools it is using at this moment. */
  tools: { call: string; tool: string; what: string }[];
}

const TERMINAL_LINES = 400;
const two = (n: number) => String(n).padStart(2, "0");
/** The time of day, as the owner's clock shows it. */
export const clockTime = (at: number) => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
const tokens = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
/** A cost as the vendor's tool estimated it. */
export const dollars = (usd: number) => (usd > 0 && usd < 0.01 ? "under $0.01" : `about $${usd.toFixed(2)}`);
export const toolLine = (tool: string, what: string) => `  ⎿ ${tool}${what ? ` ${what}` : ""}`;

const AT_REST = { lead: "Waiting to hear what you want", other: "Not running yet" };
function roleOf(m: Member, was?: Role): Role {
  const lead = m.kind === "orchestrator";
  return {
    status: lead ? "waiting" : "idle", task: lead ? AT_REST.lead : AT_REST.other, elapsed: "—", turns: 0, terminal: [],
    ...was,
    reportedModel: was?.provider === m.provider && was.model === cliModelId(m.provider, m.model) ? was.reportedModel : undefined,
    id: m.id, templateId: m.templateId ?? undefined, name: m.name, title: m.title, kind: m.kind, focus: m.focus, provider: m.provider, model: cliModelId(m.provider, m.model),
    reasoning: m.reasoning ?? undefined, authority: accessOf(m.kind), trigger: m.trigger, rules: [...m.rules], checks: [...m.checks],
  };
}

const patchRole = (m: MissionState, id: string, change: (r: Role) => Role): MissionState =>
  m.team.some((r) => r.id === id) ? { ...m, team: m.team.map((r) => (r.id === id ? change(r) : r)) } : m;
const printed = (r: Role, ...lines: TermLine[]): Role => ({ ...r, terminal: [...r.terminal, ...lines].slice(-TERMINAL_LINES) });
const said = (m: MissionState, item: FeedItem): MissionState => ({ ...m, events: [...m.events, item] });

// The level as a session's first line in its terminal says it.
const SESSION_LINE: Record<Permission, string> = { read: "read-only", ask: "asks for approval", auto: "approves for you", full: "full access" };

// An answer changes the entry that asked; a turn that ends leaves nothing waiting, since the tool no longer asks.
function settle(m: MissionState, which: (a: Approval) => boolean, state: Approval["state"], answers?: Approval["answers"]): MissionState {
  let settled = 0;
  const events = m.events.map((e) => {
    if (e.kind !== "approval" || !e.approval || e.approval.state !== "waiting" || !which(e.approval)) return e;
    settled++;
    return { ...e, approval: { ...e.approval, state, ...(answers && { answers }) } };
  });
  return settled ? { ...m, events, meta: { ...m.meta, needsYou: Math.max(0, m.meta.needsYou - settled) } } : m;
}
const expire = (m: MissionState, role: string) => settle(m, (a) => a.role === role, "expired");
const isLead = (m: MissionState, role: string) => m.team.find((r) => r.id === role)?.kind === "orchestrator";
const titleOf = (m: MissionState, role: string) => m.team.find((r) => r.id === role)?.title ?? "Project Lead";

function agentMessage(m: MissionState, role: string, message: string, text: string, at: number): FeedItem {
  const member = m.team.find(r => r.id === role);
  const lead = member?.kind === "orchestrator";
  return {
    id: lead ? `msg-${message}` : `agent-${JSON.stringify([role, member?.turns ?? 0, message])}`,
    kind: lead ? "reply" : "agent-update", from: member?.title ?? role, body: text, at, time: clockTime(at),
  };
}

function showMessage(m: MissionState, item: FeedItem): MissionState {
  // The review engine publishes a checkpoint's finding separately, with the task attached.
  if (!item.body.trim() || (item.kind === "agent-update" && /^Checkpoint-\d+(?:\s|$)/.test(item.body))) return m;
  if (!m.events.some(e => e.id === item.id)) return said(m, item);
  return { ...m, events: m.events.map(e => e.id === item.id ? { ...e, body: item.body } : e) };
}

/** The project a `created` fact begins. */
export function begin(f: Extract<Fact, { type: "created" }>): Project {
  return {
    id: f.id, folder: f.folder, createdAt: f.at, sessions: {}, work: NO_WORK,
    mission: {
      sessionParent: f.parent ?? f.checkout?.parent, checkout: f.checkout,
      meta: { id: f.id, name: f.name, goal: "", repo: f.repo, deadline: "", daysLeft: 0, projected: "—", health: "paused", progress: 0, needsYou: 0 },
      phase: "ready", brief: null, team: f.team.map((m) => roleOf(m)), decisions: [], answers: {}, discussions: {}, events: [], milestones: [],
      changeSets: [], history: [], paused: false, planNote: "", impacts: [], changes: [], planLog: [], unseen: [], reviews: {}, fresh: f.fresh,
      permission: f.permission ?? "read",
    },
  };
}

export function step(p: Project, f: Fact): Project {
  if (isTeamFact(f)) {
    const next = teamStep(p, f);
    return next.mission === p.mission && next.work === p.work ? p : { ...p, mission: next.mission, work: next.work };
  }
  const m = p.mission;
  const to = (mission: MissionState): Project => (mission === m ? p : { ...p, mission });
  const time = clockTime(f.at);
  switch (f.type) {
    case "feature-check": {
      const previous = m.featureChecks ?? [];
      const existing = previous.find(c => c.run === f.check.run);
      if (!existing && f.check.status !== "checking") return p;
      if (existing && (existing.revision !== f.check.revision || existing.wording !== f.check.wording || existing.status !== "checking" || existing.requirement !== f.check.requirement || existing.sha !== f.check.sha || existing.role !== f.check.role)) return p;
      return to({ ...m, assembledSha: f.check.status === "checking" ? f.check.sha : m.assembledSha, featureChecks: [...previous.filter(c => c.run !== f.check.run), f.check] });
    }
    case "view-read":
      return to({ ...m, unseen: m.unseen.filter(view => view !== f.view) });
    case "spec-suggested":
      if (m.specSuggestions?.some(s => s.id === f.id)) return p;
      return to({ ...m, specSuggestions: [...m.specSuggestions ?? [], { id: f.id, requestId: f.requestId, at: f.at, title: f.title, body: f.body }] });
    case "spec-suggestion-resolved":
      return to({ ...m, specSuggestions: m.specSuggestions?.map(s => s.id === f.id && !s.savedPath && !s.dismissed
        ? { ...s, savedPath: f.savedPath, dismissed: !f.savedPath } : s) });
    case "spec-selected": {
      if (p.work.approved) return p;
      if (!p.work.proposal) return to({ ...m, specification: f.documents });
      return { ...p, work: { ...p.work, proposal: null, milestones: [] },
        mission: { ...m, phase: "ready", meta: { ...m.meta, needsYou: Math.max(0, m.meta.needsYou - 1) },
          brief: null, proposal: undefined, requestId: undefined, requirements: undefined, estimate: undefined, milestones: [], specification: f.documents } };
    }
    case "session-checkout": {
      const sessions = Object.fromEntries(Object.entries(p.sessions).map(([role, prior]) => [role, { ...prior, folder: prior.folder ?? p.folder }]));
      return { ...p, folder: f.folder, sessions, mission: { ...m, permission: f.permission, checkout: f.checkout, meta: { ...m.meta, repo: f.folder } } };
    }
    case "session-named": return to({ ...m, sessionTitle: f.title });
    case "session-archived": return to({ ...m, archived: f.archived });
    case "created": return p; // a project is created once
    case "owner-said": {
      const lead = m.team.find((r) => r.kind === "orchestrator");
      const titled = m.sessionTitle ? m : { ...m, sessionTitle: f.text.trim().split(/\s+/).join(" ").slice(0, 64) || "Attachments" };
      const next = said(titled, { id: f.id, kind: "you", from: "You", time, at: f.at, body: f.text, attachments: f.attachments });
      return to(lead ? patchRole(next, lead.id, (r) => printed(r, { t: "prompt", s: `> ${f.text}` })) : next);
    }
    case "session-started": {
      const paid = f.paidBy === "subscription" ? "your subscription" : f.paidBy === "api-key" ? "an API key" : "";
      const line = [f.version ?? "", modelName([], f.model, f.provider), SESSION_LINE[f.level ?? m.permission ?? "read"], paid].filter(Boolean).join(" · ");
      const provider = f.provider ?? "claude";
      const terminalSession = provider === "claude" || provider === "codex"
        ? { id: f.session, provider, folder: f.folder ?? p.folder, permission: f.level ?? "read", codeMode: f.codeMode } as const : undefined;
      return { ...to(patchRole(m, f.role, (r) => printed({ ...r, terminalSession, reportedModel: f.model }, { t: "dim", s: line }))), sessions: { ...p.sessions, [f.role]: { id: f.session, model: f.model, paidBy: f.paidBy, provider, ...(f.level && { level: f.level }), ...(f.codeMode && { codeMode: f.codeMode }), folder: f.folder ?? undefined } } };
    }
    case "told":
      return to(patchRole(m, f.role, (r) => printed(r, ...f.text.split("\n").slice(0, 6).map((s, i): TermLine => ({ t: "prompt", s: i === 0 ? `> ${s}` : `  ${s}` })))));
    case "catch-estimated":
      return to({ ...m, catches: m.catches?.map(c => c.id === f.id && !c.later ? { ...c, later: f.later, estimatedByLead: true } : c) });
    case "progress-finding": {
      const id = `progress-${f.role}-${f.id}`;
      const entry = { id, kind: "progress-review" as const, from: titleOf(m, f.role), title: `Progress review · Task ${f.task}`, body: f.text, at: f.at, time };
      return to(m.events.some(e => e.id === id) ? { ...m, events: m.events.map(e => e.id === id ? { ...e, body: f.text } : e) } : said(m, entry));
    }
    case "agent-said": {
      // A message that arrives again has grown (more of it was written after a tool call): it stays one entry.
      const item = agentMessage(m, f.role, f.id, f.text, f.at);
      const was = m.events.find(e => e.id === item.id);
      const added = was && f.text.startsWith(was.body) ? f.text.slice(was.body.length).replace(/^\n+/, "") : f.text;
      const next = showMessage(m, item);
      return to(patchRole(next, f.role, (r) => (added ? printed(r, ...added.split("\n").map((s): TermLine => ({ t: "out", s }))) : r)));
    }
    case "tool-used":
      return to(patchRole(m, f.role, (r) => printed(r, { t: "tool", s: toolLine(f.tool, f.what) }, ...(f.ok ? [] : [{ t: "err", s: "    ✗ did not work" } as TermLine]))));
    case "refused":
      return to(patchRole(m, f.role, (r) => printed(r, { t: "warn", s: `  ⎿ ${f.tool} refused: ${f.why}` })));
    case "turn-finished": {
      const used = tokensOf(f.usage);
      // A cost is what an API key is charged. On a subscription nothing is charged for a turn, so none is shown.
      const cost = p.sessions[f.role]?.paidBy === "api-key" ? f.costUsd : null;
      const next = patchRole(expire(m, f.role), f.role, (r) => ({
        ...printed(r, { t: "dim", s: `— ${f.interrupted ? "stopped" : "done"} · ${tokens(used)} tokens${cost === null ? "" : ` · ${dollars(cost)}`} —` }),
        ...(isLead(m, f.role) ? { status: "waiting" as const, task: "Waiting for you" } : { status: "idle" as const, task: "Waiting for its next step" }), turns: r.turns + 1,
        used: { tokens: (r.used?.tokens ?? 0) + used, costUsd: cost === null ? r.used?.costUsd ?? null : (r.used?.costUsd ?? 0) + cost },
      }));
      return to(f.interrupted && !m.paused ? said(next, { id: `stop-${f.at}-${m.events.length}`, kind: "update", from: titleOf(m, f.role), time, at: f.at, body: "Stopped before it finished." }) : next);
    }
    case "turn-failed":
      return to(said(
        patchRole(expire(m, f.role), f.role, (r) => ({ ...printed(r, { t: "err", s: f.why }), status: "blocked", task: "Could not answer" })),
        { id: `fail-${f.at}-${m.events.length}`, kind: "guard", from: titleOf(m, f.role), time, at: f.at, title: `The ${titleOf(m, f.role)} could not answer`, body: f.why },
      ));
    case "member-set": {
      const was = m.team.find((r) => r.id === f.member.id);
      return to({ ...m, team: was ? m.team.map((r) => (r === was ? roleOf(f.member, was) : r)) : [...m.team, roleOf(f.member)] });
    }
    case "member-removed":
      return to(m.team.some((r) => r.id === f.role && r.kind !== "orchestrator") ? { ...m, team: m.team.filter((r) => r.id !== f.role) } : m);
    case "paused": {
      if (m.paused === f.paused) return p;
      const next = { ...m, paused: f.paused };
      return to(f.paused ? said(next, { id: `team-stop-${f.at}-${m.events.length}`, kind: "team-stop", from: "You", time, at: f.at, body: "You interrupted the team." }) : next);
    }
    case "review-mode-set": return to({ ...m, reviewMode: f.mode });
    case "permission-set":
      if (m.permission === f.level) return p;
      return to(said({ ...m, permission: f.level }, { id: `level-${f.at}-${m.events.length}`, kind: "update", from: "You", time, at: f.at, body: `Permissions set to ${PERMISSION_NAME[f.level]}.` }));
    case "permission-asked": {
      if (m.events.some((e) => e.approval?.request === f.request)) return p;
      const approval: Approval = { request: f.request, role: f.role, tool: f.tool, what: f.what, why: f.why ?? undefined, canRemember: f.canRemember, questions: f.questions, state: "waiting" };
      const next = said({ ...m, meta: { ...m.meta, needsYou: m.meta.needsYou + 1 } }, { id: `ask-${f.request}`, kind: "approval", from: titleOf(m, f.role), time, at: f.at, body: f.what, approval });
      return to(patchRole(next, f.role, (r) => printed(r, { t: "warn", s: `  ⎿ asks: ${f.tool}${f.what ? ` ${f.what}` : ""}` })));
    }
    case "request-expired": return to(settle(m, a => a.request === f.request, "expired"));
    case "permission-answered":
      return to(settle(m, (a) => a.request === f.request, !f.allowed ? "denied" : f.remember ? "allowed-always" : "allowed", f.answers));
  }
}

/** The project its facts describe, or null when they do not begin with its creation. */
export function fold(facts: Fact[]): Project | null {
  const first = facts[0];
  if (!first || first.type !== "created") return null;
  return facts.slice(1).reduce(step, begin(first));
}

/** The project with what is happening right now laid over it. */
export function withLive(m: MissionState, live: Live | undefined): MissionState {
  if (!live) return m;
  const running = live.tools.map((t): TermLine => ({ t: "tool", s: `${toolLine(t.tool, t.what)} …` }));
  const next = patchRole(m, live.role, (r) => ({ ...r, status: "working", task: live.doing, terminal: running.length ? [...r.terminal, ...running] : r.terminal }));
  const w = live.writing;
  if (!w || (w.text && "Checkpoint-".startsWith(w.text) && !isLead(m, live.role))) return next;
  return showMessage(next, agentMessage(m, live.role, w.message, w.text, w.at));
}
