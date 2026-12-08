// The team's work, folded from its facts (record 0008). Two things come out of each fact: `Work`, what the
// engine needs to carry the work on (which branch a task is on, which reviewers a round is waiting for), and
// the project the screens are shown (the plan, the changes, the reviews, the catches), in the same shapes the
// preview fills. Like the rest of the view it is pure: the same facts always give the same project.
import type { Catch } from "@shiproom/domain";
import { endedAtQuota, requirementCheck } from "@shiproom/protocol";
import type { ChangeSet, ChangedFile, Commit, FeedItem, ListItem, Milestone, MissionState, PlanTask, Review, ReviewNote, ReviewerRun, Role } from "@shiproom/protocol";
import type { CheckResult, Fact, ListEntry, PlannedMilestone } from "./facts";

export type TeamFact = Extract<Fact, { type:
  "proposed" | "plan-edited" | "approved" | "task-started" | "submitted" | "round-started" | "reviewed" | "list-sent" |
  "merged" | "merge-conflict" | "task-blocked" | "task-dropped" | "task-resumed" | "decision-raised" | "decided" }>;
const TEAM_FACTS = new Set<Fact["type"]>(["proposed", "plan-edited", "approved", "task-started", "submitted", "round-started", "reviewed", "list-sent", "merged", "merge-conflict", "task-blocked", "task-dropped", "task-resumed", "decision-raised", "decided"]);
export const isTeamFact = (f: Fact): f is TeamFact => TEAM_FACTS.has(f.type);

/** Where one task stands. */
export interface TaskWork {
  requirements?: string[];
  waivedRequirements?: string[];
  requirementEvidence?: PlanTask["requirementEvidence"];
  id: string; milestone: string; title: string; detail: string; owner: string;
  state: "todo" | "active" | "review" | "fixing" | "owner" | "merged" | "blocked";
  branch?: string; worktree?: string; base?: string;
  /** The commit last handed to the reviewers, and how many times a change was handed over. */
  sha?: string; submissions: number;
  /** The review round under way or last closed, and the last round allowed. */
  round: number; limit: number;
  reviewRevisions?: Record<string, number>;
  reviewers: { role: string; model?: string; checks: string[]; reported?: CheckResult[] }[];
  /** The one list from the round that last closed, and that round. */
  list: ListEntry[];
  listRound?: number;
  /** The files that conflicted when it last could not be merged, until the engineer hands the resolution over. */
  conflict?: string[];
  why?: string; // what blocks it
  /** The branch a dropped change is kept on: nothing worked on is lost. */
  kept?: string;
}

/** What the engine needs to carry the team's work on. */
export interface Work {
  proposal: { role: string; shape: "ticket" | "milestone" | "plan"; title: string; summary: string; at: number } | null;
  milestones: PlannedMilestone[];
  approved: { branch: string; base: string; at: number; repository?: string } | null;
  tasks: Record<string, TaskWork>;
  decisions: Record<string, { projectWide?: boolean; task?: string; kind: string; options: string[]; answer?: string }>;
}
export const NO_WORK: Work = { proposal: null, milestones: [], approved: null, tasks: {}, decisions: {} };

/** The rounds a change gets before what is still not met goes to the owner (decision 3). */
export const ROUNDS = 2;

const two = (n: number) => String(n).padStart(2, "0");
const clock = (at: number) => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
const day = (at: number) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const names = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const csOf = (task: string) => `cs-${task}`;

/** Each milestone waits for the previous one. Within it, an engineer holds one task through review. */
export function elapsedMinutes(milestones: PlannedMilestone[]): number | undefined {
  let total = 0;
  for (const milestone of milestones) {
    const byOwner = new Map<string, number>();
    for (const task of milestone.tasks) {
      if (!task.minutes) return undefined;
      byOwner.set(task.owner, (byOwner.get(task.owner) ?? 0) + task.minutes);
    }
    total += Math.max(0, ...byOwner.values());
  }
  return total || undefined;
}
function runtimeSpan(minutes: number): string {
  const total = Math.round(minutes);
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60), rest = total % 60;
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

type Titles = (role: string) => string;

function planned(w: Work, title: Titles, defaultDue: string): Milestone[] {
  return w.milestones.map((ms) => {
    const tasks = ms.tasks.map((t): PlanTask => {
      const tw = w.tasks[t.id];
      const base = { requirements: t.requirements, requirementEvidence: tw?.requirementEvidence, waivedRequirements: tw?.waivedRequirements, branch: tw?.branch ?? tw?.kept, id: t.id, title: t.title, detail: t.detail, owner: title(tw?.owner ?? t.owner) };
      if (!tw || (tw.state === "todo" && !tw.kept)) return { ...base, state: "todo" };
      if (tw.state === "active" || tw.state === "fixing" || tw.state === "review" || tw.state === "owner") {
        const pending = Object.entries(w.decisions).find(([, d]) => (d.task === t.id || d.projectWide) && !d.answer);
        if (pending) return { ...base, state: "blocked", note: "Waiting for your decision", waitsOn: { decision: pending[0] } };
      }
      switch (tw.state) {
        case "todo": return { ...base, state: "dropped", note: `Dropped on your decision. Its work is kept on ${tw.kept}` };
        case "merged": return { ...base, state: "done" };
        case "active": return { ...base, state: "active" };
        case "fixing": return { ...base, state: "active", note: `Fixing ${plural(tw.list.length, "item")} from review round ${tw.round}` };
        case "review": return { ...base, state: "review", note: tw.round > 1 ? `Review round ${tw.round}` : undefined };
        case "blocked": return { ...base, state: "blocked", note: tw.why, pendingReviewers: tw.sha && !tw.conflict?.length ? tw.reviewers.filter(r => !r.reported).map(r => r.role) : undefined };
        case "owner": {
          const decision = Object.entries(w.decisions).find(([, d]) => d.task === tw.id && !d.answer)?.[0];
          return { ...base, state: "blocked", note: "Waiting for your decision", waitsOn: decision ? { decision } : undefined };
        }
      }
    });
    const state = tasks.length > 0 && tasks.every((t) => t.state === "done" || t.state === "dropped") ? "done" : tasks.some((t) => t.state !== "todo") ? "active" : "todo";
    return { id: ms.id, title: ms.title, due: ms.due ?? defaultDue, state, tasks };
  });
}

function reviewOf(t: TaskWork, title: Titles, was?: Review): Review {
  const inRound = new Set(t.reviewers.map((r) => r.role));
  // Reviewers who are not in this round keep what they found in the last one.
  const kept = (was?.reviewers ?? []).filter((r) => !inRound.has(r.roleId));
  const reviewers: ReviewerRun[] = [...kept, ...t.reviewers.map((r): ReviewerRun => ({
    roleId: r.role, title: title(r.role), model: r.model, state: r.reported ? "done" : "running",
    checks: r.checks.map((text) => {
      const found = r.reported?.find((c) => c.check === text);
      return found ? { text, state: found.met ? "pass" : "fail", why: found.why } : { text, state: r.reported ? "skip" : "running" };
    }),
  }))];
  const stage: Review["stage"] = t.state === "merged" ? "met" : t.state === "owner" ? "owner" : t.state === "fixing" ? "fixing" : "reviewing";
  const list: ListItem[] = t.list.map((i) => ({ ...i, state: t.state === "fixing" ? "sent" : t.state === "merged" ? "met" : "fixed" }));
  return { reviewers, round: t.round, sha: (t.sha ?? "").slice(0, 7), stage, wait: 0, ran: t.reviewers.map((r) => r.role), list, limit: t.limit };
}

// A reviewer's not-met check with a place in the change becomes a note on that line of that file.
function notesFor(path: string, t: TaskWork, title: Titles): ReviewNote[] {
  return t.reviewers.flatMap((r) => (r.reported ?? []).flatMap((c): ReviewNote[] => {
    const m = c.where ? /^(.+?):(\d+)/.exec(c.where) : null;
    if (c.met || !m || (m[1] !== path && !path.endsWith(`/${m[1]}`))) return [];
    return [{ role: title(r.role), line: Number(m[2]), severity: "medium", text: c.why ?? c.check, failsCheck: c.check, status: t.state === "merged" ? "fixed" : "open" }];
  }));
}

const says = (m: MissionState, item: Omit<FeedItem, "time">, at: number): MissionState =>
  ({ ...m, events: [...m.events, { ...item, time: clock(at), at }] });

export interface TeamProject { mission: MissionState; work: Work }

/** The project and its work after one of the team's facts. */
export function teamStep(p: TeamProject, f: TeamFact): TeamProject {
  const { work: w, mission: m } = p;
  const title: Titles = (role) => m.team.find((r) => r.id === role)?.title ?? "A member who left the team";
  const lead = m.team.find((r) => r.kind === "orchestrator")?.title ?? "Project Lead";
  const role = (id: string, change: (r: Role) => Role): MissionState => ({ ...m, team: m.team.map((r) => (r.id === id ? change(r) : r)) });
  const task = (id: string) => w.tasks[id];
  const withTask = (id: string, change: (t: TaskWork) => TaskWork): Work => (w.tasks[id] ? { ...w, tasks: { ...w.tasks, [id]: change(w.tasks[id]) } } : w);
  const shown = (work: Work, mission: MissionState): TeamProject => {
    const milestones = planned(work, title, mission.meta.deadline);
    const all = milestones.flatMap((x) => x.tasks);
    const done = all.filter((t) => t.state === "done").length;
    // Finished when nothing is left to do: every task merged, or dropped on the owner's decision.
    const finished = !!work.approved && all.length > 0 && all.every((t) => t.state === "done" || t.state === "dropped");
    return {
      work,
      mission: {
        ...mission, milestones,
        phase: finished ? "done" : mission.phase,
        meta: { ...mission.meta, progress: all.length ? done / all.length : 0, health: finished ? "done" : mission.meta.health },
      },
    };
  };

  switch (f.type) {
    case "proposed": {
      if (w.approved) return p; // an approved plan changes only through the owner (decision 2)
      // Older proposals record human working days. They supply neither agent runtime nor an owner deadline.
      const estimate = "minutes" in f ? { minutes: f.minutes, span: runtimeSpan(f.minutes), finish: "" } : undefined;
      const work: Work = { ...w, proposal: { role: f.role, shape: f.shape, title: f.title, summary: f.summary, at: f.at }, milestones: f.milestones };
      return shown(work, {
        ...m, pendingProposalDecisions: undefined, phase: "plan-review", requestId: f.requestId, requirements: f.requirements, proposal: f.shape, estimate,
        meta: { ...m.meta, goal: f.title, needsYou: m.phase === "plan-review" ? m.meta.needsYou : m.meta.needsYou + 1 },
        brief: { time: clock(f.at), title: f.title, body: f.summary, bullets: [] },
      });
    }
    case "plan-edited": {
      if (w.approved || !w.proposal) return p;
      const minutes = elapsedMinutes(f.milestones);
      const estimate = minutes ? { minutes, span: runtimeSpan(minutes), finish: "" }
        : JSON.stringify(w.milestones) === JSON.stringify(f.milestones) ? m.estimate : undefined;
      return shown({ ...w, milestones: f.milestones }, { ...m, estimate, meta: { ...m.meta, deadline: f.deadline ?? m.meta.deadline, daysLeft: f.daysLeft ?? m.meta.daysLeft } });
    }
    case "approved": {
      if (w.approved || !w.proposal) return p;
      const tasks = Object.fromEntries(w.milestones.flatMap((ms) => ms.tasks.map((t): [string, TaskWork] => [t.id, {
        id: t.id, milestone: ms.id, requirements: t.requirements, title: t.title, detail: t.detail, owner: t.owner, state: "todo", submissions: 0, round: 0, limit: ROUNDS, reviewers: [], list: [],
      }])));
      const what = w.proposal.shape === "plan" ? "plan" : w.proposal.shape;
      const due = m.meta.deadline ? ` · due ${m.meta.deadline}` : "";
      const next = says({
        ...m, phase: "active", planNote: `You approved this ${what} on ${day(f.at)} at ${clock(f.at)}.`,
        meta: { ...m.meta, health: "on-track", projected: m.meta.deadline, needsYou: Math.max(0, m.meta.needsYou - 1) },
        history: [{ id: `approved-${f.at}`, date: `${day(f.at)} · ${clock(f.at)}`, kind: "deadline", title: `${what[0].toUpperCase()}${what.slice(1)} approved${due}`, summary: w.proposal.title, by: "You" }, ...m.history],
        planLog: [{ id: `plan-${f.at}`, version: m.planLog.length + 1, date: `${day(f.at)} · ${clock(f.at)}`, title: `${what[0].toUpperCase()}${what.slice(1)} approved`, by: "You", why: `${plural(Object.keys(tasks).length, "task")}${due}. Finished work is merged into ${f.branch}.`, deltas: [] }, ...m.planLog],
      }, { id: `approved-${f.at}`, kind: "milestone", from: "You", title: `You approved the ${what}`, body: `Finished work is merged into \`${f.branch}\`. Your own branch is not touched.` }, f.at);
      return shown({ ...w, approved: { branch: f.branch, base: f.base, at: f.at, repository: f.repository }, tasks }, next);
    }
    case "task-started": {
      const t = task(f.task);
      if (!t) return p;
      const work = withTask(f.task, (x) => ({ ...x, state: "active", owner: f.role, branch: f.branch, worktree: f.worktree, base: f.base, why: undefined }));
      const next = says(role(f.role, (r) => ({ ...r, status: "working", task: `${f.task} ${t.title}`, branch: f.branch })),
        { id: `start-${f.task}-${f.at}`, kind: "update", from: title(f.role), body: `Started ${f.task} ${t.title} on \`${f.branch}\`.` }, f.at);
      return shown(work, next);
    }
    case "submitted": {
      const t = task(f.task);
      if (!t) return p;
      const fixing = t.state === "fixing";
      const files: ChangedFile[] = f.files.map((x) => ({ path: x.path, add: x.add, del: x.del, diff: x.cut ? [...x.diff, { kind: "hunk", s: `… ${plural(x.cut, "more line")} not shown` }] : x.diff, notes: [] }));
      const add = f.files.reduce((n, x) => n + x.add, 0), del = f.files.reduce((n, x) => n + x.del, 0);
      const commit: Commit = { sha: f.sha.slice(0, 7), message: f.message.split("\n")[0], author: title(f.role), time: clock(f.at), add, del };
      const cs: ChangeSet = { id: csOf(f.task), worktree: t.worktree, at: f.at, task: `${f.task} ${t.title}`, author: title(f.role), branch: t.branch ?? "", state: "reviewing", checks: [], reviews: [], files };
      const work = withTask(f.task, (x) => ({ ...x, state: "review", sha: f.sha, submissions: x.submissions + 1, conflict: undefined }));
      const fixed = f.answers?.filter((a) => a.fixed).length ?? 0;
      const body = fixing
        ? `Answered the list from round ${t.round} on ${f.task} in one commit, \`${commit.sha}\`: ${fixed} of ${t.list.length} fixed. ${f.summary}`
        : `Handed ${f.task} ${t.title} to review, commit \`${commit.sha}\` (+${add} −${del}). ${f.summary}`;
      const next = says({
        ...role(f.role, (r) => ({ ...r, status: "waiting", task: `${f.task} is in review` })),
        changeSets: [...m.changeSets.filter((c) => c.id !== cs.id), cs],
        branchLog: { ...m.branchLog, [cs.branch]: [commit, ...(m.branchLog?.[cs.branch] ?? [])] },
        unseen: m.unseen.includes("changes") ? m.unseen : [...m.unseen, "changes"],
      }, { id: `submit-${f.task}-${f.at}`, kind: "update", from: title(f.role), body }, f.at);
      return shown(work, next);
    }
    case "round-started": {
      const t = task(f.task);
      if (!t) return p;
      // The same round started again (picked up after it was held, or with a reviewer gone) keeps what was already reported.
      const work = withTask(f.task, (x) => ({ ...x, round: f.round, sha: f.sha,
        reviewRevisions: x.round === f.round && x.sha === f.sha ? x.reviewRevisions
          : Object.fromEntries((m.requirements ?? []).filter(r => x.requirements?.includes(requirementCheck(r))).map(r => [requirementCheck(r), r.revision ?? 1])),
        state: "review", why: undefined, reviewers: f.reviewers.map((r) => {
        const was = x.round === f.round && x.sha === f.sha ? x.reviewers.find((y) => y.role === r.role && y.checks.join("\n") === r.checks.join("\n")) : undefined;
        return was?.reported ? was : { role: r.role, checks: r.checks };
      }) }));
      const tw = work.tasks[f.task];
      const reviewing = new Set(f.reviewers.map((r) => r.role));
      return shown(work, {
        ...m, team: m.team.map((r) => (reviewing.has(r.id) ? { ...r, status: "reviewing", task: `Reviewing ${f.task}, round ${f.round}` } : r)),
        reviews: { ...m.reviews, [csOf(f.task)]: reviewOf(tw, title, m.reviews[csOf(f.task)]) },
        changeSets: m.changeSets.map((c) => (c.id === csOf(f.task) ? { ...c, state: "reviewing", reviews: f.reviewers.map((r) => ({ role: title(r.role), verdict: "pending" })) } : c)),
      });
    }
    case "reviewed": {
      const t = task(f.task);
      if (!t || t.round !== f.round || !t.reviewers.some((r) => r.role === f.role && !r.reported)) return p;
      const reviewer = m.team.find(member => member.id === f.role);
      const evidence = f.checks.filter(c => t.sha && t.requirements?.includes(c.check)).map(c => ({
        requirement: c.check, revision: t.reviewRevisions?.[c.check], reviewer: title(f.role), sha: t.sha!, round: f.round, met: c.met, why: c.why, where: c.where,
      }));
      const work = withTask(f.task, (x) => ({ ...x, requirementEvidence: evidence.length ? [...(x.requirementEvidence ?? []), ...evidence] : x.requirementEvidence, reviewers: x.reviewers.map((r) => (r.role === f.role ? { ...r, model: reviewer?.reportedModel ?? reviewer?.model, reported: f.checks } : r)) }));
      const tw = work.tasks[f.task];
      const unmet = f.checks.filter((c) => !c.met);
      // A problem found in the first round is a catch, credited to whoever found it (decisions, Visibility).
      const caught: Catch[] = f.round === 1 ? unmet.map((c, i) => ({
        id: `catch-${f.task}-${f.role}-${i}`, at: f.at, time: clock(f.at), by: [title(f.role)], in: title(t.owner), stage: "review", task: f.task, csId: csOf(f.task),
        check: c.check, where: c.where, what: c.why ?? c.check, state: "open", then: "Flagged for follow-up", later: c.later,
      })) : [];
      return shown(work, {
        ...role(f.role, (r) => ({ ...r, status: "idle", task: `Reviewed ${f.task}` })),
        reviews: { ...m.reviews, [csOf(f.task)]: reviewOf(tw, title, m.reviews[csOf(f.task)]) },
        changeSets: m.changeSets.map((c) => (c.id !== csOf(f.task) ? c : {
          ...c, reviews: c.reviews.map((v) => (v.role === title(f.role) ? { ...v, verdict: unmet.length ? "changes" : "approve" } : v)),
          files: c.files.map((x) => ({ ...x, notes: notesFor(x.path, tw, title) })),
        })),
        catches: caught.length ? [...(m.catches ?? []), ...caught] : m.catches,
      });
    }
    case "list-sent": {
      const t = task(f.task);
      if (!t) return p;
      const work = withTask(f.task, (x) => ({ ...x, state: "fixing", list: f.items, listRound: f.round }));
      const failed = t.reviewers.flatMap((r) => (r.reported ?? []).filter((c) => !c.met)).length;
      const merged = f.items.filter((i) => i.how === "merged").length, settled = f.items.filter((i) => i.how === "settled").length;
      const overlap = [merged && `merged ${plural(merged, "duplicate")}`, settled && `settled ${plural(settled, "disagreement")}`].filter(Boolean).join(" and ");
      const from = names([...new Set(f.items.flatMap((i) => i.from))]);
      const body = `Round ${f.round} on ${f.task} closed. ${plural(failed, "not-met check")} from ${from} went to the ${title(t.owner)} once, as one list of ${f.items.length}${overlap && f.role ? `: the ${title(f.role)} ${overlap} first` : ""}.`;
      return shown(work, says({
        ...role(t.owner, (r) => ({ ...r, status: "working", task: `Fixing ${plural(f.items.length, "item")} on ${f.task}` })),
        reviews: { ...m.reviews, [csOf(f.task)]: reviewOf(work.tasks[f.task], title, m.reviews[csOf(f.task)]) },
        changeSets: m.changeSets.map((c) => (c.id === csOf(f.task) ? { ...c, state: "changes-requested" } : c)),
      }, { id: `list-${f.task}-${f.round}`, kind: "update", from: lead, body }, f.at));
    }
    case "merged": {
      const t = task(f.task);
      if (!t) return p;
      const work = withTask(f.task, (x) => ({ ...x, state: "merged", why: undefined, waivedRequirements: f.waived ? x.reviewers.flatMap(r => r.reported?.filter(c => !c.met && x.requirements?.includes(c.check)).map(c => c.check) ?? []) : undefined }));
      const merge: Commit = { sha: f.sha.slice(0, 7), message: `Merge ${f.task} ${t.title}`, author: lead, time: clock(f.at), add: 0, del: 0 };
      const waived = f.waived ? ` with ${plural(f.waived, "check")} not met, as you decided` : "";
      return shown(work, says({
        ...role(t.owner, (r) => ({ ...r, status: "idle", task: `Finished ${f.task}`, branch: undefined })),
        reviews: { ...m.reviews, [csOf(f.task)]: { ...reviewOf(work.tasks[f.task], title, m.reviews[csOf(f.task)]), waived: f.waived } },
        changeSets: m.changeSets.map((c) => (c.id === csOf(f.task) ? { ...c, state: "ready" } : c)),
        assembledSha: f.sha, repoLog: [merge, ...(m.repoLog ?? [])],
        catches: (m.catches ?? []).map((c) => (c.task === f.task && c.state === "open" ? { ...c, state: f.waived ? "open" : "fixed", then: f.waived ? "Merged as it is on your decision" : "Fixed before the merge" } : c)),
      }, { id: `merged-${f.task}`, kind: "update", from: lead, body: `Merged ${f.task} ${t.title} into \`${f.into}\`${waived}.` }, f.at));
    }
    case "merge-conflict": {
      const t = task(f.task);
      if (!t) return p;
      // The change goes back to its engineer to resolve; the review that follows is not counted against its rounds.
      return shown(withTask(f.task, (x) => ({ ...x, state: "active", limit: x.limit + 1, conflict: f.files })), says(role(t.owner, (r) => ({ ...r, status: "working", task: `Resolving a conflict on ${f.task}` })),
        { id: `conflict-${f.task}-${f.at}`, kind: "update", from: lead, body: `${f.task} could not be merged: ${names(f.files.map((x) => `\`${x}\``))} changed on the project branch too. It went back to the ${title(t.owner)} to resolve.` }, f.at));
    }
    case "task-blocked": {
      const t = task(f.task);
      if (!t) return p;
      // Older sessions recorded a generic reason even when the reviewer CLI printed a quota notice.
      const exhausted = m.team.find(r => f.why.startsWith(`The ${r.title} stopped without reporting its review`) && endedAtQuota(r.terminal));
      const why = exhausted
        ? `The ${exhausted.title} reached its provider quota before submitting its review. Switch the affected reviewers to an available provider or retry after the quota resets.`
        : f.why;
      return shown(withTask(f.task, (x) => ({ ...x, state: "blocked", why })), says(role(t.owner, (r) => ({ ...r, status: "blocked", task: `Blocked on ${f.task}` })),
        { id: `blocked-${f.task}-${f.at}`, kind: "guard", blockedTask: f.task, from: title(t.owner), title: `${f.task} is blocked`, body: why }, f.at));
    }
    case "task-dropped": {
      const t = task(f.task);
      if (!t) return p;
      const work = withTask(f.task, (x) => ({ ...x, state: "todo", kept: x.branch, branch: undefined, worktree: undefined, base: undefined, sha: undefined, round: 0, limit: ROUNDS, reviewers: [], list: [], listRound: undefined, conflict: undefined, why: "Change dropped on your decision" }));
      const { [csOf(f.task)]: _gone, ...reviews } = m.reviews;
      return shown(work, says({ ...role(t.owner, (r) => ({ ...r, status: "idle", task: "Waiting for the next task", branch: undefined })), reviews, changeSets: m.changeSets.filter((c) => c.id !== csOf(f.task)) },
        { id: `dropped-${f.task}-${f.at}`, kind: "update", from: lead, body: `${f.task} is dropped. Nothing on it is lost: its work is kept on \`${t.branch}\`, not merged.` }, f.at));
    }
    case "task-resumed": {
      const t = task(f.task);
      if (!t || t.state !== "blocked") return p;
      const owner = f.role ?? t.owner;
      const work = withTask(f.task, (x) => ({ ...x, state: f.to, owner, why: undefined }));
      const doing = f.to === "review" ? `${f.task} is in review` : f.to === "fixing" ? `Fixing ${plural(t.list.length, "item")} on ${f.task}` : `${f.task} ${t.title}`;
      return shown(work, says(role(owner, (r) => ({ ...r, status: f.to === "review" ? "waiting" : "working", task: doing })),
        { id: `resumed-${f.task}-${f.at}`, kind: "update", from: title(owner), body: `Picked ${f.task} ${t.title} up again where it stopped.` }, f.at));
    }
    case "decision-raised": {
      if (w.decisions[f.id]) return p;
      const work: Work = { ...w, decisions: { ...w.decisions, [f.id]: { projectWide: !f.task && !!w.approved, task: f.task, kind: f.kind, options: f.options.map((o) => o.id) } } };
      const t = f.task ? task(f.task) : undefined;
      if (t && f.kind === "review") work.tasks = { ...work.tasks, [t.id]: { ...t, state: "owner" } };
      return shown(work, {
        ...m, meta: { ...m.meta, needsYou: m.meta.needsYou + 1 },
        decisions: [...m.decisions, {
          id: f.id, amendment: f.amendment, kind: f.kind, title: f.title, question: f.question, context: f.context, options: f.options, recommended: f.recommended,
          model: f.impact ? { ...f.impact, author: title(f.role) } : undefined,
          raisedBy: title(f.role), blocks: t ? `${f.task} ${t.title}` : !w.approved ? "Proposal approval" : "Project work", waiting: clock(f.at), time: clock(f.at), at: f.at,
        }],
        unseen: m.unseen.includes("decisions") ? m.unseen : [...m.unseen, "decisions"],
      });
    }
    case "decided": {
      const d = w.decisions[f.id];
      if (!d || d.answer || !d.options.includes(f.option)) return p;
      const decision = m.decisions.find((x) => x.id === f.id);
      const option = decision?.options.find((o) => o.id === f.option);
      let work: Work = { ...w, decisions: { ...w.decisions, [f.id]: { ...d, answer: f.option } } };
      const heldTask = d.task && work.tasks[d.task];
      if (heldTask && f.id === `impact-${heldTask.id}-${heldTask.sha}` && f.option === "revise") {
        work = { ...work, tasks: { ...work.tasks, [heldTask.id]: { ...heldTask, state: "active" } } };
      }
      let requirements = m.requirements;
      const amendment = decision?.amendment;
      if (amendment?.accept === f.option && requirements?.some(r => r.id === amendment.id && r.text === amendment.before)) {
        requirements = requirements.map(r => r.id === amendment.id ? { id: r.id, text: amendment.after, revision: (r.revision ?? 1) + 1, decisionIds: [...new Set([...(r.decisionIds ?? []), f.id])] } : r);
        const previous = requirementCheck({ id: amendment.id, text: amendment.before });
        const replacement = requirementCheck({ id: amendment.id, text: amendment.after });
        const revise = <T extends { requirements?: string[] }>(t: T): T => t.requirements?.includes(previous) ?
          { ...t, requirements: t.requirements.map(r => r === previous ? replacement : r) } : t;
        work = { ...work, milestones: work.milestones.map(ms => ({ ...ms, tasks: ms.tasks.map(revise) })),
          tasks: Object.fromEntries(Object.entries(work.tasks).map(([id, t]) => [id, revise(t)])) };
      }
      // "again" on a review: one more round is allowed for what is still not met.
      if (d.kind === "review" && d.task && f.option === "again" && work.tasks[d.task]) work = { ...work, tasks: { ...work.tasks, [d.task]: { ...work.tasks[d.task], limit: work.tasks[d.task].round + 1 } } };
      return shown(work, {
        ...m, pendingProposalDecisions: !w.approved && w.proposal ? [...m.pendingProposalDecisions ?? [], f.id] : m.pendingProposalDecisions, requirements, answers: { ...m.answers, [f.id]: f.option }, meta: { ...m.meta, needsYou: Math.max(0, m.meta.needsYou - 1) },
        history: decision && option ? [{ id: `decided-${f.id}`, decisionId: f.id, assumptions: f.assumptions, date: `${day(f.at)} · ${clock(f.at)}`, kind: decision.kind === "architecture" ? "architecture" : decision.kind === "deadline" ? "deadline" : decision.kind === "scope" ? "scope" : "decision", title: `${decision.title}: ${option.label}`, summary: option.tradeoff, by: "You" }, ...m.history] : m.history,
      });
    }
  }
}
