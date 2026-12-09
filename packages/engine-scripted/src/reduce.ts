// What each command, and each thing the script makes happen, does to the workspace. One pure step:
// the workspace before, what happened, the workspace after. The engine (engine.ts) owns the timing.
import { accessOf, type AgentTemplate, type Catch } from "@shiproom/domain";
import { PERMISSION_NAME, sizeOf, type ChangeSet, type Command, type Decision, type FeedItem, type MissionState, type Notice, type OwnerCall, type PlanDelta, type PlanRevision, type Provider, type ReviewNote, type Rule, type Shape, type Unmet, type View } from "@shiproom/protocol";
import { roleFrom } from "./demo/projects";
import { shaFor } from "./demo/repo";
import { assess } from "./impact";
import { draft, estimateOf, listOf, sentence } from "./judgement";
import { ownerCall, tick, type Step } from "./reviews";
import { clock, nextSeq, peekSeq, uid } from "./runtime";

// What the engine keeps. The workspace the screens are shown is this, plus what never changes (engine.ts).
export interface State {
  missions: MissionState[];
  open: string;
  autonomy: Record<string, Rule>;
  templates: AgentTemplate[];
  providers: Provider[];
  notice: Notice | null;
}

// What the script makes happen by itself, some time after a command: an agent answering, a review moving on.
export type Happening =
  | { type: "said"; mission: string; text: string; attachments?: FeedItem["attachments"] }
  | { type: "say-reply"; mission: string; text: string }
  | { type: "request-work"; mission: string; text: string; attachments?: FeedItem["attachments"] }
  | { type: "plan-drafted"; mission: string; shape: Shape }
  | { type: "impact-request"; mission: string; id: string; text: string; attachments?: FeedItem["attachments"] }
  | { type: "impact-ready"; mission: string; id: string }
  | { type: "discuss-reply"; mission: string; id: string; text: string }
  | { type: "live-update"; mission: string; from: string; text: string }
  | { type: "review-tick"; mission: string }
  | { type: "note-fixed"; mission: string; csId: string; path: string; line: number; role: string }
  | { type: "merge"; mission: string; csId: string }
  | { type: "provider-fixed"; id: string }
  | { type: "notice"; text: string };
export type Action = Exclude<Command, { type: "say" | "look-away" }> | Happening;

// Changes one project. When `f` hands the project back as it was (it is gone, paused, or what the action
// names no longer exists), the state comes back as it was too, so nothing downstream is told of a change.
function patchMission(s: State, id: string, f: (m: MissionState) => MissionState): State {
  let changed = false;
  const missions = s.missions.map((m) => {
    if (m.meta.id !== id) return m;
    const next = f(m);
    if (next !== m) changed = true;
    return next;
  });
  return changed ? { ...s, missions } : s;
}
const ev = (e: Omit<FeedItem, "id" | "time">): FeedItem => ({ id: uid(), time: clock(), seq: nextSeq(), ...e });
const rev = (m: MissionState, r: Omit<PlanRevision, "id" | "version" | "date">): PlanRevision[] => [{ id: uid(), seq: nextSeq(), version: (m.planLog[0]?.version ?? 0) + 1, date: `Today · ${clock()}`, ...r }, ...m.planLog];
const mark = (m: MissionState, ...views: View[]): View[] => Array.from(new Set([...m.unseen, ...views]));

// What a review step changes outside the review itself: the change's state, the lifecycle of its notes,
// the branch's commits and the Briefing.
function applyStep(m: MissionState, csId: string, step: Step, engineer: string): MissionState {
  const round = step.review.round;
  const trail = (n: ReviewNote, status: ReviewNote["status"], who: string, what: string): ReviewNote => ({ ...n, status, trail: [...(n.trail ?? []), { at: clock(), who, what }] });
  const notes = (c: ChangeSet, f: (n: ReviewNote) => ReviewNote): ChangeSet => ({ ...c, files: c.files.map((x) => ({ ...x, notes: x.notes.map(f) })) });
  const change = (c: ChangeSet): ChangeSet => {
    if (step.sent) return notes({ ...c, state: "changes-requested" }, (n) => (n.failsCheck && n.status === "open" ? trail(n, "fixing", n.role, `Sent to the ${engineer} in round ${round}'s list`) : n));
    // The fix is in: the change is back with its reviewers, and only the notes that went in the list are fixed.
    if (step.landed) return notes({ ...c, state: "reviewing" }, (n) => (n.failsCheck && n.status === "fixing" ? trail(n, "fixed", engineer, `Fixed in commit ${step.landed!.sha}`) : n));
    // The re-check did not accept the fix: the note is open again, and its trail says so.
    if (step.owner) return notes(c, (n) => (n.failsCheck && n.status === "fixed" ? trail(n, "open", n.role, `Re-checked in round ${round}: still not met`) : n));
    if (step.met) return notes({ ...c, state: "ready", checks: c.checks.map((k) => ({ ...k, state: "pass" })), reviews: c.reviews.map((r) => ({ ...r, verdict: r.verdict === "comment" ? r.verdict : "approve" })) },
      (n) => (n.failsCheck && n.status === "fixed" ? trail(n, "fixed", n.role, `Re-checked in round ${round}: met`) : n));
    return c;
  };
  const cs = m.changeSets.find((c) => c.id === csId)!;
  const branch = cs.branch;
  // Each line names its round, and the round opens the review it is about.
  const events = step.events.map((e) => ev({ kind: "update", from: e.from, body: e.body.replace(/\bround \d+\b/i, (x) => `[[${x}|branch:${branch}]]`) }));
  // No round left: the owner gets one decision card (decision 4), after the line that announces it.
  const decision = step.owner && ownerDecision(csId, cs.task, step.review.round, step.owner, engineer);
  // A first round that closes with a list is where catches are made: one for each thing found, credited to
  // whoever found it. Items two reviewers disagreed on are a ruling, not a catch. When the fix lands, they close.
  const task = cs.task.split(" ")[0];
  const known = m.catches ?? [];
  const caught: Catch[] = step.sent && round === 1 && !known.some((k) => k.csId === csId)
    ? step.review.list.filter((i) => i.how !== "settled").map((i) => ({
        id: uid(), seq: nextSeq(), time: clock(), by: i.from, in: engineer, stage: "review" as const, task, csId,
        what: i.text, state: "open" as const, then: `With the ${engineer} now, in round 1's list.`, later: i.later,
      }))
    : [];
  const catches = [...known.map((k) => (step.landed && k.csId === csId && k.state === "open" ? { ...k, state: "fixed" as const, then: `Fixed in commit ${step.landed.sha}.` } : k)), ...caught];
  return {
    ...m,
    catches,
    reviews: { ...m.reviews, [csId]: step.review },
    changeSets: m.changeSets.map((c) => (c.id === csId ? change(c) : c)),
    branchLog: step.landed ? { ...m.branchLog, [branch]: [{ ...step.landed, author: engineer, time: clock() }, ...(m.branchLog?.[branch] ?? [])] } : m.branchLog,
    decisions: decision ? [...m.decisions.filter((d) => d.id !== decision.id), decision] : m.decisions,
    answers: decision ? Object.fromEntries(Object.entries(m.answers).filter(([id]) => id !== decision.id)) : m.answers,
    meta: decision ? { ...m.meta, needsYou: m.meta.needsYou + 1 } : m.meta,
    unseen: decision ? mark(m, "changes", "briefing", "decisions") : caught.length ? mark(m, "changes", "catches") : step.sent || step.landed || step.met ? mark(m, "changes") : m.unseen,
    events: [...m.events, ...events],
  };
}

// The decision a change raises when it is still not met after its last round. In the real app the Project
// Lead writes it (the wording, the options that fit, its recommendation); this is the mock's stand-in.
// Not "rv-": the Briefing already keys each change's review entry that way.
const REVIEW_DECISION = "review-";
const reviewDecisionId = (csId: string) => `${REVIEW_DECISION}${csId}`;
function ownerDecision(csId: string, task: string, round: number, unmet: Unmet[], engineer: string): Decision {
  const n = unmet.length;
  const who = Array.from(new Set(unmet.map((u) => u.from)));
  const they = listOf(who.map((w) => `the ${w}`));
  const it = n === 1 ? "it" : "them";
  return {
    id: reviewDecisionId(csId), kind: "review", seq: nextSeq(), time: clock(), waiting: "0 min", urgent: true,
    title: `${task.replace(/^\S+\s/, "")}: ${plural(n, "check")} still not met`,
    question: `What should happen with ${task}?`,
    context: `${sentence(they)} checked it in ${plural(round, "round")}. After the ${engineer}'s fix, ${n === 1 ? "one check is" : `${n} checks are`} still not met: ${unmet.map((u) => `“${u.check}”: ${u.why}`).join(" ")} There is no round ${round + 1} unless you allow one.`,
    options: [
      { id: "again", label: "One more fix round", detail: `The ${engineer} gets what is still not met once more, as one list, and ${they} re-${who.length === 1 ? "checks" : "check"} only that.`, tradeoff: `About one more round of work and review on this task. If ${n === 1 ? "it is" : "they are"} still not met, it comes back to you.` },
      { id: "accept", label: "Merge it as it is", detail: `The change merges with ${n === 1 ? "this check" : "these checks"} not met, and a follow-up task for ${it} goes on the plan.`, tradeoff: `The task ships now. The gap stays in the product until the follow-up is done.` },
      { id: "drop", label: "Drop this change", detail: "The branch is closed without merging and the task goes back on the plan as not started.", tradeoff: "Nothing from this branch ships. The task is built again from the start." },
    ],
    recommended: "again",
    raisedBy: "Project Lead",
    blocks: `${task} (1 task). Everything else continues.`,
  };
}

// What the owner's answer does to a change that was still not met after its last round.
function reviewDecided(m: MissionState, d: Decision, call: OwnerCall): MissionState {
  const o = d.options.find((x) => x.id === call)!;
  const csId = d.id.slice(REVIEW_DECISION.length);
  const cs = m.changeSets.find((c) => c.id === csId);
  const rv = m.reviews[csId];
  const answered: MissionState = {
    ...m, answers: { ...m.answers, [d.id]: call }, meta: { ...m.meta, needsYou: Math.max(0, m.meta.needsYou - 1) },
    history: [{ id: uid(), date: `Today ${clock()}`, kind: "decision", title: `${d.title}: ${o.label}`, summary: o.tradeoff, by: "You" }, ...m.history],
  };
  if (!cs || !rv || rv.stage !== "owner") return answered; // the change is gone or already moved on: only record the answer
  const taskId = cs.task.split(" ")[0];
  const engineer = m.team.find((r) => r.kind === "implementor")?.title ?? "Full-Stack Engineer";
  const say = (body: string) => [...m.events, ev({ kind: "reply", from: "Project Lead", body })];
  const round = `[[round ${rv.round + 1}|branch:${cs.branch}]]`;
  if (call === "again") return {
    ...answered, reviews: { ...m.reviews, [csId]: ownerCall(rv, "again") }, unseen: mark(m, "changes"),
    changeSets: m.changeSets.map((c) => (c.id !== csId ? c : {
      ...c, state: "changes-requested",
      files: c.files.map((f) => ({ ...f, notes: f.notes.map((n) => (n.failsCheck && n.status === "open" ? { ...n, status: "fixing" as const, trail: [...(n.trail ?? []), { at: clock(), who: "You", what: "Allowed one more fix round" }] } : n)) })),
    })),
    events: say(`Recorded: one more fix round on ${cs.task}. What is still not met went to the ${engineer} once more, and ${round} re-checks only that. If it is still not met then, it comes back to you.`),
  };
  const unmet = rv.reviewers.flatMap((r) => r.checks.filter((c) => c.state === "fail"));
  if (call === "accept") {
    // Each check that stays not met becomes a follow-up task right after the task it belongs to.
    const milestones = m.milestones.map((ms) => {
      const at = ms.tasks.findIndex((t) => t.id === taskId);
      if (at === -1) return ms;
      const last = Math.max(...ms.tasks.map((t) => Number(t.id.split(".")[1]) || 0));
      const follow = unmet.map((c, i) => ({ id: `${taskId.split(".")[0]}.${last + 1 + i}`, title: `Follow-up to ${taskId}: ${c.text.charAt(0).toLowerCase()}${c.text.slice(1)}`, owner: engineer, state: "todo" as const, note: "Merged with this not met, on your decision" }));
      return { ...ms, tasks: [...ms.tasks, ...follow] };
    });
    const added = milestones.flatMap((ms) => ms.tasks).filter((t) => !m.milestones.some((ms) => ms.tasks.some((x) => x.id === t.id)));
    return {
      ...answered, milestones, reviews: { ...m.reviews, [csId]: ownerCall(rv, "accept") }, unseen: mark(m, "changes", "plan"),
      // "ready" is what the Project Lead merges; the review keeps saying which checks were not met.
      changeSets: m.changeSets.map((c) => (c.id === csId ? { ...c, state: "ready" } : c)),
      planLog: added.length ? rev(m, { title: `${d.title}: ${o.label}`, by: "You", why: o.tradeoff, link: { view: "decisions", label: "Open decision" }, deltas: added.map((t) => ({ kind: "added", text: `${t.id} ${t.title}` })) }) : m.planLog,
      events: say(`Recorded: merge ${cs.task} as it is. ${added.length ? `${listOf(added.map((t) => t.id))} ${added.length === 1 ? "is" : "are"} on the plan as the follow-up.` : ""} I'm merging it now.`),
    };
  }
  return {
    ...answered, unseen: mark(m, "changes", "plan"),
    changeSets: m.changeSets.filter((c) => c.id !== csId),
    reviews: Object.fromEntries(Object.entries(m.reviews).filter(([id]) => id !== csId)),
    milestones: m.milestones.map((ms) => ({ ...ms, tasks: ms.tasks.map((t) => (t.id === taskId ? { ...t, state: "todo" as const, note: "Change dropped on your decision" } : t)) })),
    planLog: rev(m, { title: `${d.title}: ${o.label}`, by: "You", why: o.tradeoff, link: { view: "decisions", label: "Open decision" }, deltas: [{ kind: "changed", text: cs.task, before: "In review", after: "Not started" }] }),
    events: say(`Recorded: ${cs.task} is dropped. I closed ${cs.branch} without merging and put the task back on the plan as not started.`),
  };
}

const approved = (m: MissionState) => (m.proposal === "ticket" ? "Ticket" : m.proposal === "milestone" ? "Milestone" : "Plan");
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function reduce(s: State, a: Action): State {
  switch (a.type) {
    // The owner is looking at this part of this project: it is no longer new, and it is where a relaunch returns.
    case "look": {
      if (!s.missions.some((m) => m.meta.id === a.project)) return s;
      return patchMission(s.open === a.project ? s : { ...s, open: a.project }, a.project, (m) => (m.unseen.includes(a.view) ? { ...m, unseen: m.unseen.filter((v) => v !== a.view) } : m));
    }
    case "notice": return { ...s, notice: { id: (s.notice?.id ?? 0) + 1, text: a.text } };

    case "decide": return patchMission(s, a.project, (m) => {
      // What a command names can be gone by the time it arrives (answered already, merged, dropped). Then
      // nothing changes, here and in every case below.
      const d = m.decisions.find((x) => x.id === a.id);
      const o = d?.options.find((x) => x.id === a.option);
      if (!d || !o || Object.hasOwn(m.answers, d.id)) return m;
      if (d.kind === "review") return reviewDecided(m, d, a.option as OwnerCall);
      const milestones = m.milestones.map((ms) => ({ ...ms, tasks: ms.tasks.map((t) => (t.state === "blocked" && t.waitsOn?.decision === d.id ? { ...t, state: "todo" as const, note: `Decided: ${o.label}`, waitsOn: undefined } : t)) }));
      const changes = m.changes.map((c) => (m.meta.id === "lumen" && d.id === "d7" && c.task.startsWith("3.1") ? { ...c, status: "decided" as const, summary: `You chose ${o.label}. The Full-Stack Engineer starts it next.`, reviewedBy: [`You decided: ${o.label}`], branch: "shiproom/3.1-offline-storage", worktree: "~/.shiproom/worktrees/lumen/3.1-offline-storage" } : c));
      const unblocked = m.milestones.flatMap((x) => x.tasks).filter((t) => t.state === "blocked" && t.waitsOn?.decision === d.id);
      const deltas: PlanDelta[] = unblocked.map((t) => ({ kind: "unblocked", text: `${t.id} ${t.title}`, before: t.note, after: `Ready · ${o.label}` }));
      if (d.kind === "scope") deltas.push({ kind: "changed", text: d.title, before: "Open question", after: o.label });
      return {
        ...m, answers: { ...m.answers, [a.id]: a.option }, milestones, changes,
        planLog: deltas.length ? rev(m, { title: `${d.title}: ${o.label}`, by: "You", why: o.tradeoff, link: { view: "decisions", label: "Open decision" }, deltas }) : m.planLog,
        unseen: mark(m, "plan", "decisions"),
        meta: { ...m.meta, needsYou: Math.max(0, m.meta.needsYou - 1) },
        history: [{ id: uid(), decisionId: d.id, assumptions: a.assumptions, date: `Today ${clock()}`, kind: d.kind === "architecture" ? "architecture" : d.kind === "deadline" ? "deadline" : d.kind === "scope" ? "scope" : "decision", title: `${d.title}: ${o.label}`, summary: o.tradeoff, by: "You", result: d.kind === "architecture" ? `ADR ${String(m.history.length + 1).padStart(4, "0")}` : undefined }, ...m.history],
        events: [...m.events,
          ev({ kind: "reply", from: "Project Lead", body: `Recorded: ${o.label}.` }),
          ev({ kind: "update", from: "Project Lead", body: `Handed to the Full-Stack Engineer and Architect: “${d.title}: ${o.label}”. Blocked work resumes.` })],
      };
    });
    case "discuss": return patchMission(s, a.project, (m) => (!m.decisions.some((x) => x.id === a.id) ? m : { ...m, discussions: { ...m.discussions, [a.id]: [...(m.discussions[a.id] ?? []), { who: "you", text: a.text, time: clock() }] } }));
    case "discuss-reply": return patchMission(s, a.mission, (m) => ({ ...m, discussions: { ...m.discussions, [a.id]: [...(m.discussions[a.id] ?? []), { who: "orchestrator", text: a.text, time: clock() }] } }));

    case "said": return patchMission(s, a.mission, (m) => ({ ...m, events: [...m.events, ev({ kind: "you", from: "You", body: a.text, attachments: a.attachments })] }));
    case "note-act": return patchMission(s, a.project, (m) => {
      const cs = m.changeSets.find((c) => c.id === a.csId);
      const note = cs?.files.find((f) => f.path === a.path)?.notes.find((n) => n.line === a.line && n.role === a.role);
      if (!cs || !note) return m;
      const what = a.act === "apply" ? "Sent to the Full-Stack Engineer" : a.act === "dismiss" ? `You dismissed it: ${a.reason || "not needed"}` : "You made it a follow-up task 4.4";
      const status = a.act === "apply" ? "fixing" : a.act === "dismiss" ? "dismissed" : "deferred";
      const milestones = a.act === "defer" ? m.milestones.map((ms) => (ms.id === "m4" ? { ...ms, tasks: [...ms.tasks, { id: "4.4", title: note.text.split(".")[0].slice(0, 60), owner: "Full-Stack Engineer", state: "todo" as const, note: `From ${note.role}'s note on ${cs.task.split(" ")[0]}` }] } : ms)) : m.milestones;
      return {
        ...m, milestones,
        changeSets: m.changeSets.map((c) => (c.id !== a.csId ? c : { ...c, files: c.files.map((f) => (f.path !== a.path ? f : { ...f, notes: f.notes.map((n) => (n !== note ? n : { ...n, status, trail: [...(n.trail ?? []), { at: clock(), who: "You", what }] })) })) })),
        events: [...m.events, ev({ kind: "update", from: a.act === "apply" ? "Full-Stack Engineer" : "Project Lead", body: a.act === "apply" ? `Fixing ${note.role}'s note on ${a.path.split("/").pop()} in ${cs.task.split(" ")[0]}.` : a.act === "dismiss" ? `${note.role}'s note on ${cs.task.split(" ")[0]} dismissed by you.` : `${note.role}'s note became task 4.4 in milestone 4.` })],
      };
    });
    case "note-fixed": return patchMission(s, a.mission, (m) => (!m.changeSets.some((c) => c.id === a.csId && c.files.some((f) => f.path === a.path && f.notes.some((n) => n.line === a.line && n.role === a.role && n.status === "fixing"))) ? m : {
      ...m,
      changeSets: m.changeSets.map((c) => (c.id !== a.csId ? c : { ...c, files: c.files.map((f) => (f.path !== a.path ? f : { ...f, notes: f.notes.map((n) => (n.line === a.line && n.role === a.role && n.status === "fixing" ? { ...n, status: "fixed" as const, trail: [...(n.trail ?? []), { at: clock(), who: "Full-Stack Engineer", what: "Fixed in commit 9b03f7e" }] } : n)) })) })),
      events: [...m.events, ev({ kind: "update", from: "Full-Stack Engineer", body: `Fixed ${a.role}'s note on ${a.path.split("/").pop()}: ++done++.` })],
    }));
    case "review-tick": return patchMission(s, a.mission, (m) => {
      if (m.paused) return m;
      const who = {
        engineer: m.team.find((r) => r.kind === "implementor")?.title ?? "Full-Stack Engineer",
        settler: (m.team.find((r) => r.kind === "lead") ?? m.team.find((r) => r.kind === "orchestrator"))?.title ?? "Project Lead",
      };
      return m.changeSets.reduce((acc, cs) => {
        const rv = acc.reviews[cs.id];
        if (!rv) return acc;
        const step = tick(rv, cs.task.split(" ")[0], who);
        return step.review === rv ? acc : applyStep(acc, cs.id, step, who.engineer);
      }, m);
    });
    case "live-update": return patchMission(s, a.mission, (m) => ({ ...m, events: [...m.events, ev({ kind: "update", from: a.from, body: a.text })] }));
    case "say-reply": return patchMission(s, a.mission, (m) => ({ ...m, events: [...m.events, ev({ kind: "reply", from: "Project Lead", body: a.text })] }));
    case "set-review-mode": return s; // Scripted teams follow their prerecorded review schedule.
    case "set-permission": return patchMission(s, a.project, (m) => ((m.permission ?? "ask") === a.level ? m : { ...m, permission: a.level, events: [...m.events, ev({ kind: "update", from: "You", body: `Permissions set to ${PERMISSION_NAME[a.level]}.` })] }));
    case "answer-permission": return s; // the script's agents never ask
    // The sample projects have no task held up by a tool: nothing to try again.
    case "retry-task": return s;
    case "pause-team": return patchMission(s, a.project, (m) => a.paused === !!m.paused ? m : ({ ...m, paused: !m.paused, events: [...m.events, ev({ kind: m.paused ? "update" : "team-stop", from: m.paused ? "Project Lead" : "You", body: m.paused ? "Team resumed." : "You interrupted the team." })] }));

    case "agent-pause": return patchMission(s, a.project, (m) => (!m.team.some((r) => r.id === a.roleId) ? m : { ...m, team: m.team.map((r) => (r.id === a.roleId ? { ...r, status: r.status === "stopped" ? "working" : "stopped" } : r)) }));

    case "upsert-role": return patchMission(s, a.project, (m) => {
      const exists = m.team.some((r) => r.id === a.role.id);
      const role = { ...a.role, authority: accessOf(a.role.kind) };
      return {
        ...m,
        team: exists ? m.team.map((r) => (r.id === role.id ? role : r)) : [...m.team, role],
        unseen: exists ? m.unseen : mark(m, "agents"),
        events: exists ? m.events : [...m.events, ev({ kind: "reply", from: "Project Lead", body: `${a.role.title} joined the team. It starts with the next ${a.role.trigger.toLowerCase().replace(/^on /, "")}.` })],
      };
    });
    case "add-role": return reduce(s, { type: "upsert-role", project: a.project, role: roleFrom(a.template) });
    case "remove-role": return patchMission(s, a.project, (m) => (!m.team.some((r) => r.id === a.roleId) ? m : { ...m, team: m.team.filter((r) => r.id !== a.roleId) }));

    case "merge": return patchMission(s, a.mission, (m) => {
      const c = m.changeSets.find((x) => x.id === a.csId);
      if (!c) return m;
      const lines = c.files.reduce((n, f) => ({ add: n.add + f.add, del: n.del + f.del }), { add: 0, del: 0 });
      const taskId = c.task.split(" ")[0];
      const milestones = m.milestones.map((ms) => ({ ...ms, tasks: ms.tasks.map((t) => (t.id === taskId ? { ...t, state: "done" as const, note: "Merged" } : t)) }));
      return {
        ...m, changeSets: m.changeSets.filter((x) => x.id !== a.csId), milestones,
        changes: m.changes.map((r) => (r.task.split(" ")[0] === taskId ? { ...r, status: "merged" as const, time: clock() } : r)),
        unseen: mark(m, "plan", "briefing"),
        meta: { ...m.meta, progress: Math.min(1, m.meta.progress + 0.06) },
        repoLog: [{ sha: shaFor(c.branch + clock()), message: `Merge ${c.task}`, author: "Project Lead", time: clock(), ...lines }, ...(m.repoLog ?? [])],
        events: [...m.events, ev({ kind: "milestone", from: "Project Lead", title: `Merged · ${c.task}`, body: `${m.reviews[c.id]?.waived ? `You decided to merge it with ${plural(m.reviews[c.id].waived!, "check")} not met, so` : "Every check was met, so"} I merged [[${c.branch}|branch:${c.branch}]] into the project branch. Your main branch is untouched until you ship.` })],
      };
    });

    case "impact-request": return patchMission(s, a.mission, (m) => ({
      ...m,
      impacts: [...m.impacts, { id: a.id, seq: peekSeq() + 0.5, request: a.text, status: "assessing", verdict: "caution", stance: "", metrics: [], changes: [], risks: [], alternatives: [], basis: [], asIsProjected: m.meta.projected, asIsDeltaDays: 0, time: clock() }],
      events: [...m.events, ev({ kind: "you", from: "You", body: a.text, attachments: a.attachments })],
    }));
    case "impact-ready": return patchMission(s, a.mission, (m) => {
      const tasks = m.milestones.flatMap((x) => x.tasks);
      const facts = { name: m.meta.name, deadline: m.meta.deadline, projected: m.meta.projected === "—" ? m.meta.deadline : m.meta.projected, progress: m.meta.progress, tasksDone: tasks.filter((t) => t.state === "done").length, tasksTotal: tasks.length };
      const req = m.impacts.find((x) => x.id === a.id);
      if (!req || req.status !== "assessing") return m; // gone, or already answered (a resumed check is only answered once)
      const done = assess(a.id, req.request, facts, clock());
      return {
        ...m,
        impacts: m.impacts.map((x) => (x.id === a.id ? { ...done, seq: x.seq } : x)),
        events: [...m.events, ev({ kind: "reply", from: "Project Lead", body: done.verdict === "push-back"
          ? "Architect recommends against this as asked. Impact and alternatives below. Nothing changes until you confirm."
          : "Impact below. Nothing changes until you confirm." })],
      };
    });
    case "impact-resolve": return patchMission(s, a.project, (m) => {
      const im = m.impacts.find((x) => x.id === a.id);
      const alt = im?.alternatives.find((x) => x.id === a.alt);
      // Only an impact check that is waiting for the owner can be answered, and "this one instead" needs the one.
      if (!im || im.status !== "pending" || (a.outcome === "alternative" && !alt)) return m;
      const projected = a.outcome === "confirmed" ? im.asIsProjected : alt ? alt.projected : m.meta.projected;
      const deadline = a.outcome === "confirmed" && im.newDeadline ? im.newDeadline : m.meta.deadline;
      const late = projected !== "—" && new Date(`${projected} 2026`) > new Date(`${deadline} 2026`);
      const summary = a.outcome === "cancelled" ? "Cancelled after reading the impact. Nothing changed." :
        a.outcome === "confirmed" ? im.metrics.slice(0, 4).map((x) => `${x.label} ${x.value}`).join(" · ") : `${alt!.label}. ${alt!.numbers}`;
      return {
        ...m,
        impacts: m.impacts.map((x) => (x.id === a.id ? { ...x, status: a.outcome, chosen: a.alt } : x)),
        changes: a.outcome === "cancelled" || im.verdict !== "push-back" ? m.changes : [{
          id: uid(), kind: "stack", title: a.outcome === "confirmed" ? `App rewritten: “${im.request}”` : alt!.label,
          summary: a.outcome === "confirmed" ? "You confirmed the rewrite after the impact check. The plan was re-made around it." : `You chose the Architect's alternative. ${alt!.numbers}.`,
          agent: "Architect", agentKind: "lead", agentId: "lead", model: "astra-6.2", task: "Plan change", branch: "shiproom/plan-change", worktree: "—",
          status: "decided", reviewedBy: ["You confirmed after reading the impact"], time: clock(),
          before: { type: "stack", caption: "Before", items: [{ label: "Expo SDK 54" }, { label: "React Native" }, { label: "TypeScript" }, { label: "expo-av" }] },
          after: a.outcome === "confirmed"
            ? { type: "stack", caption: "After", items: [{ label: "Expo SDK 54", state: "removed" }, { label: "React Native", state: "removed" }, { label: "TypeScript", state: "removed" }, { label: "Python", state: "added" }, { label: "Kivy", state: "added" }] }
            : { type: "stack", caption: "After", items: [{ label: "Expo SDK 54" }, { label: "React Native" }, { label: "TypeScript" }, { label: "expo-av" }, { label: "Python content service", state: "added" }, { label: "FastAPI", state: "added" }] },
          measured: { author: "", basis: "", baseline: "before", inputs: [], metrics: [] },
        }, ...m.changes],
        meta: a.outcome === "cancelled" ? m.meta : { ...m.meta, projected, deadline, health: late ? "at-risk" : "on-track" },
        planLog: a.outcome === "cancelled" ? m.planLog : rev(m, {
          title: a.outcome === "confirmed" ? `Your change: “${im.request}”` : `Alternative: ${alt!.label}`, by: "You, after the Architect's impact check", why: a.outcome === "confirmed" ? im.stance : alt!.numbers,
          link: { view: "decisions", label: "Open the impact check" },
          deltas: [
            { kind: "changed", text: "Projected finish", before: m.meta.projected, after: projected },
            ...(deadline !== m.meta.deadline ? [{ kind: "changed" as const, text: "Deadline", before: m.meta.deadline, after: deadline }] : []),
            ...(a.outcome === "confirmed" ? im.changes.slice(0, 3).map((c) => ({ kind: "added" as const, text: c })) : [{ kind: "added" as const, text: alt!.label, after: alt!.numbers }]),
          ],
        }),
        unseen: a.outcome === "cancelled" ? m.unseen : mark(m, "plan", "decisions"),
        history: [{ id: uid(), date: `Today ${clock()}`, kind: a.outcome === "cancelled" ? "decision" : im.verdict === "push-back" ? "architecture" : "scope", title: a.outcome === "cancelled" ? `Kept the plan: “${im.request}”` : a.outcome === "confirmed" ? `Confirmed: “${im.request}”` : `Chose instead: ${alt!.label}`, summary, by: "You, after the Architect's impact assessment" }, ...m.history],
        events: [...m.events, ev(a.outcome === "cancelled"
          ? { kind: "reply", from: "Project Lead", body: "Understood. Nothing changed, and the team carries on with the plan." }
          : { kind: "milestone", from: "Project Lead", title: a.outcome === "confirmed" ? "Change confirmed" : "Alternative confirmed", body: `${summary}. The Architect has updated the plan and the projected finish is now ${projected}.` }),
          ...(a.outcome === "cancelled" ? [] : [ev({ kind: "update", from: "Project Lead", body: `Handed to the Full-Stack Engineer, Architect and QA Specialist: “${a.outcome === "confirmed" ? im.request : alt!.label}”.` })])],
      };
    });

    case "enable-session-coding": case "create-session": case "archive-session": case "rename-session": case "review-session": case "integrate-session": return s;
    case "create-mission": {
      const id = a.id;
      if (s.missions.some((m) => m.meta.id === id)) return s; // the same command arriving twice makes one project
      const team = a.team.map((t, i) => roleFrom(t, { id: i === 0 ? "orchestrator" : `${t.id}-${uid()}`, status: i === 0 ? "waiting" : "idle", task: i === 0 ? "Waiting to hear what you want" : "Waiting for the first task" }));
      const others = team.slice(1).map((r) => r.title);
      const m: MissionState = {
        meta: { id, name: a.name, goal: "", repo: a.repo, deadline: "", daysLeft: 0, projected: "—", health: "paused", progress: 0, needsYou: 0 },
        phase: "ready", brief: null, team, decisions: [], answers: {}, discussions: {}, milestones: [], changeSets: [], history: [],
        paused: false, reviews: {}, planNote: "", impacts: [], changes: [], planLog: [], unseen: [], fresh: a.fresh,
        events: [ev({ kind: "reply", from: "Project Lead", body: `I'm set up in ${a.repo}${others.length ? ` with the ${others.length < 2 ? others[0] : `${others.slice(0, -1).join(", ")} and ${others[others.length - 1]}`}` : ""}. Tell me what you want to ${a.fresh ? "build" : "add or change"}, in your own words. I'll come back with a ticket, a milestone or a plan, with its numbers, and nobody writes code until you approve it.` })],
      };
      return { ...s, missions: [m, ...s.missions], open: id };
    }
    // Removes the project from Shiproom's list. The folder and everything in it stay as they are.
    case "remove-mission": {
      if (!s.missions.some((m) => m.meta.id === a.id)) return s;
      const missions = s.missions.filter((m) => m.meta.id !== a.id);
      return { ...s, missions, open: missions.some((m) => m.meta.id === s.open) ? s.open : missions[0]?.meta.id ?? "" };
    }
    case "request-work": return patchMission(s, a.mission, (m) => ({
      ...m, phase: "drafting", meta: { ...m.meta, goal: a.text },
      team: m.team.map((r) => (r.kind === "orchestrator" ? { ...r, status: "working", task: "Working out what your request takes" } : r)),
      events: [...m.events, ev({ kind: "you", from: "You", body: a.text, attachments: a.attachments })],
    }));
    case "plan-drafted": return patchMission(s, a.mission, (m) => {
      if (m.phase !== "drafting") return m; // already answered (a resumed request is only answered once)
      const est = estimateOf(a.shape);
      const engineer = m.team.find((r) => r.kind === "implementor")?.title ?? "Full-Stack Engineer";
      const what = a.shape === "plan" ? "a plan" : `a ${a.shape}`;
      return {
        ...m, phase: "plan-review", proposal: a.shape, estimate: est, milestones: draft(a.shape, m.meta.goal, engineer),
        meta: { ...m.meta, deadline: est.finish, daysLeft: est.days, needsYou: 1 },
        team: m.team.map((r) => (r.kind === "orchestrator" ? { ...r, status: "waiting", task: `Waiting for you to approve the ${a.shape}` } : r)),
        events: [...m.events, ev({ kind: "reply", from: "Project Lead", body: `I read the ${m.fresh ? "project" : "code"} and worked this out with the ${m.team.find((r) => r.kind === "lead")?.title ?? engineer}: it's ${what}, ${est.span} of work. Change anything you like, then approve it. Nobody writes code until you do.` })],
      };
    });
    // A proposal can be edited and approved; an approved plan changes only through an impact check.
    case "set-deadline": return patchMission(s, a.project, (m) => (m.phase !== "plan-review" ? m : { ...m, meta: { ...m.meta, deadline: a.deadline, daysLeft: a.daysLeft } }));
    case "set-milestones": return patchMission(s, a.project, (m) => (m.phase !== "plan-review" ? m : { ...m, milestones: a.milestones }));
    case "verify-requirement":
    case "resolve-spec-suggestion":
    case "plan-from-spec": return s;
    case "approve-plan": return patchMission(s, a.project, (m) => (m.phase !== "plan-review" ? m : {
      ...m, phase: "active", planNote: `You approved this ${m.proposal ?? "plan"} today at ${clock()}.`,
      meta: { ...m.meta, health: "on-track", projected: m.meta.deadline, needsYou: 0 },
      milestones: m.milestones.map((ms, i) => ({ ...ms, state: i === 0 ? "active" : ms.state, tasks: ms.tasks.map((t, j) => (i === 0 && j === 0 ? { ...t, state: "active" } : t)) })),
      team: m.team.map((r) => ({ ...r, status: r.kind === "implementor" ? "working" : r.kind === "lead" ? "reviewing" : r.kind === "orchestrator" ? "waiting" : "idle", task: r.kind === "implementor" ? `1.1 ${m.milestones[0]?.tasks[0]?.title ?? ""}` : r.kind === "lead" ? "Watching the plan and deadline" : r.kind === "orchestrator" ? "Will brief you on progress" : "Waiting for the first finished task", branch: r.kind === "implementor" ? `shiproom/1.1-${(m.milestones[0]?.tasks[0]?.title ?? "task").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").slice(0, 3).join("-")}` : undefined })),
      history: [{ id: uid(), date: `Today ${clock()}`, kind: "deadline", title: `${approved(m)} approved · due ${m.meta.deadline}`, summary: sizeOf(m), by: "You" }],
      planLog: rev(m, { title: `${approved(m)} approved`, by: "You", why: `${sizeOf(m)}, due ${m.meta.deadline}.`, deltas: [] }),
      events: [...m.events, ev({ kind: "milestone", from: "Project Lead", title: `${approved(m)} approved. The team has started.`, body: "The Full-Stack Engineer is on task 1.1 in its own worktree. I'll brief you as things land and bring you only the decisions that matter." })],
    }));

    // Only a rule that exists can be changed: the list is Shiproom's, not the sender's.
    case "team-speed":
    case "provider-mode": return s; // Provider processes only run in a real workspace.
    case "autonomy": return !Object.hasOwn(s.autonomy, a.what) || s.autonomy[a.what] === a.rule ? s : { ...s, autonomy: { ...s.autonomy, [a.what]: a.rule } };
    case "upsert-template": {
      const template = { ...a.template, authority: accessOf(a.template.kind) };
      const exists = s.templates.some((t) => t.id === template.id);
      return { ...s, templates: exists ? s.templates.map((t) => (t.id === template.id ? template : t)) : [...s.templates, template] };
    }
    case "remove-template": return !s.templates.some((t) => t.id === a.id) ? s : { ...s, templates: s.templates.filter((t) => t.id !== a.id) };
    case "provider-fix": return !s.providers.some((p) => p.id === a.id) ? s : { ...s, providers: s.providers.map((p) => (p.id === a.id ? { ...p, fixing: true } : p)) };
    case "provider-fixed": return !s.providers.some((p) => p.id === a.id) ? s : { ...s, providers: s.providers.map((p) => (p.id === a.id ? { ...p, status: "ready", version: p.latest ?? p.version, signedIn: true, fixing: false } : p)) };
    case "add-provider": return { ...s, providers: [...s.providers, { id: "claude", name: a.name, cli: a.cli, version: "detected", account: "Local", plan: "—", signedIn: true, usage: 0, windowResets: "—", status: "ready" } as Provider] };
  }
}
