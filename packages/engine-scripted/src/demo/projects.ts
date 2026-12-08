// The four sample projects of demo mode. Each shows the screens in a different situation: mid-way and on
// track (Lumen Reading), at risk with a decision waiting (Atlas API migration), a first milestone waiting for
// approval (Harbor Invoices), and finished with a team of two (Portfolio site).
import { accessOf, type AgentTemplate } from "@shiproom/domain";
import type { MissionState, Role } from "@shiproom/protocol";
import { library } from "@shiproom/role-packs";
import { draft, estimateOf } from "../judgement";
import { seedReviews } from "../reviews";
import { clone, uid } from "../runtime";
import { atlasCatches, harborCatches, seedCatches } from "./catches";
import { atlasChanges, lumenChanges as lumenRecords } from "./changes";
import { changeSets as lumenChanges, decisions as lumenDecisions, feed, history as lumenHistory, milestones as lumenMilestones, missions, roles as lumenRoles } from "./lumen";
import { atlasDecisions } from "./scenarios/atlas";
import { branchCommits, projectCommits } from "./repo";

function lumen(): MissionState {
  const b = feed.find((f) => f.kind === "briefing")!;
  return {
    meta: missions[0], phase: "active",
    brief: { time: b.time, title: b.title!, body: b.body, bullets: b.bullets! },
    team: clone(lumenRoles), decisions: clone(lumenDecisions), answers: {}, discussions: {},
    events: [
      ...feed.filter((f) => f.kind === "guard" || f.kind === "milestone").reverse(),
      { id: "lu1", kind: "update", time: "14:33", from: "Full-Stack Engineer", body: "Pushed 2.4 highlight timing to [[its worktree|worktree:shiproom/2.4-word-highlight]]: +48 −6 lines in useWordClock.ts." },
    ],
    milestones: clone(lumenMilestones), changeSets: clone(lumenChanges), history: clone(lumenHistory),
    paused: false, reviews: seedReviews(lumenRoles), catches: seedCatches(lumenRoles), planNote: "You approved this plan on Nov 24.", impacts: [], changes: clone(lumenRecords), planLog: [
      { id: "pv3", version: 3, date: "Nov 26 · 17:40", title: "Narration switched to recorded audio", by: "You, on the Architect's proposal", why: "On-device voices sounded robotic to children in the pilot.", link: { view: "decisions", label: "Open ADR 0006" }, deltas: [
        { kind: "changed", text: "2.3 Narration audio pipeline", before: "On-device speech (AVSpeechSynthesizer)", after: "Pre-recorded audio + word timings" },
        { kind: "added", text: "3.2 Download manager", after: "Needed to fetch lesson audio packs" },
      ] },
      { id: "pv2", version: 2, date: "Nov 25 · 10:15", title: "Leaderboards removed from the beta", by: "You, on UI/UX Specialist's suggestion", why: "Not appropriate for ages 6–9; QA agreed.", link: { view: "decisions", label: "Open decision" }, deltas: [
        { kind: "removed", text: "4.2 Class leaderboards", before: "Milestone 4, 2 days" },
        { kind: "changed", text: "Projected finish", before: "Dec 12", after: "Dec 10" },
      ] },
      { id: "pv1", version: 1, date: "Nov 24 · 09:30", title: "Plan approved", by: "You", why: "4 milestones, 13 tasks, due Dec 12.", deltas: [] },
    ], unseen: ["plan"],
  };
}

function roleFrom(t: AgentTemplate, patch: Partial<Role> = {}): Role {
  return {
    id: `${t.id}-${uid()}`, templateId: t.id, name: t.name, title: t.title, kind: t.kind, focus: t.focus, provider: t.provider, model: t.model,
    authority: accessOf(t.kind), trigger: t.trigger, rules: [...t.rules], checks: [...t.checks], reasoning: (t as AgentTemplate & { reasoning?: string }).reasoning || undefined,
    status: "idle", task: "Ready", elapsed: "—", turns: 0,
    terminal: [{ t: "dim", s: `${t.provider === "claude" ? "claude" : t.provider} · ${t.model} · ${accessOf(t.kind) === "worktree" ? "own worktree" : "read-only"}` }],
    ...patch,
  };
}
const T = (id: string) => library.find((t) => t.id === id)!;

function atlas(): MissionState {
  const m = atlasSeed();
  return { ...m, catches: atlasCatches(m.team) };
}
function atlasSeed(): MissionState {
  return {
    meta: { ...missions.find((x) => x.id === "atlas")!, needsYou: atlasDecisions.length }, phase: "active",
    brief: {
      time: "14:10", title: "Heads up · the deadline is at risk",
      body: "At today's pace we finish !!Dec 6, 2 days late!!. [[One decision|need-first]] can hold **Dec 4**.",
      bullets: ["**18 of 22** endpoints on v2, 0 differences in shadow tests.", "Backfill at !!40%!! of planned speed; batching fix in progress."],
    },
    team: [
      roleFrom(T("orchestrator"), { id: "orchestrator", status: "waiting", task: "Waiting for your deadline decision" }),
      roleFrom(T("lead"), { id: "lead", status: "reviewing", task: "Re-projecting the finish date" }),
      roleFrom(T("implementor"), { id: "implementor", model: "sonnet-5.5", status: "working", task: "Batching webhook backfill commits", branch: "shiproom/backfill-batch",
        terminal: [{ t: "prompt", s: "> Make the backfill commit in batches of 500" }, { t: "tool", s: "  ⎿ Edit jobs/backfill.py (+22 −9)" }, { t: "ok", s: "    ✓ 41 passed" }] }),
      roleFrom(T("qa"), { id: "qa", status: "idle", task: "Last: approved endpoint 18" }),
    ],
    decisions: clone(atlasDecisions),
    answers: {}, discussions: {},
    events: [{ id: "e1", kind: "guard", time: "13:40", from: "Architect", title: "Deadline projection changed", body: "Backfill throughput dropped after the 10 million row mark. New projection: Dec 6." }],
    milestones: [
      { id: "m1", title: "v2 endpoints", due: "Nov 30", state: "active", tasks: [
        { id: "1.1", title: "Migrate 22 endpoints", owner: "Full-Stack Engineer", state: "active", note: "18 of 22" },
        { id: "1.2", title: "Shadow-test against production replays", owner: "QA Specialist", state: "active" },
      ] },
      { id: "m2", title: "Cutover", due: "Dec 4", state: "todo", tasks: [
        { id: "2.1", title: "Webhook backfill", owner: "Full-Stack Engineer", state: "active", note: "Behind plan" },
        { id: "2.2", title: "Cutover runbook and rollback", owner: "Full-Stack Engineer", state: "blocked", note: "Waiting for your decision", waitsOn: { decision: "a1" } },
      ] },
    ],
    changeSets: [], history: [
      { id: "ah3", date: "Today 13:40", kind: "guard", title: "Finish date re-projected to Dec 6", summary: "Backfill speed dropped after the 10 million row mark.", by: "Architect" },
      { id: "ah2", date: "Nov 22", kind: "architecture", title: "Shadow traffic before the cutover", summary: "Every v2 endpoint answers a week of production replays before it takes real traffic.", by: "You, on the Architect's proposal", result: "0 differences so far" },
      { id: "ah1", date: "Nov 20", kind: "deadline", title: "Deadline set: Dec 4", summary: "Zero-downtime cutover to v2.", by: "You" },
    ],
    paused: false, reviews: {}, planNote: "You approved this plan on Nov 20.", impacts: [], changes: clone(atlasChanges), planLog: [{ id: "av2", version: 2, date: "Nov 27 · 13:40", title: "Finish date re-projected", by: "Architect", why: "Backfill throughput dropped after 10 million rows.", link: { view: "briefing", label: "See the deadline decision", anchor: "need-a1" }, deltas: [{ kind: "changed", text: "Projected finish", before: "Dec 4", after: "Dec 6" }] }, { id: "av1", version: 1, date: "Nov 20 · 16:00", title: "Plan approved", by: "You", why: "2 milestones, due Dec 4.", deltas: [] }], unseen: ["plan", "briefing"],
  };
}

// A project whose first request has just been sized: a milestone is waiting for approval, nothing is decided
// yet, and the one catch so far was made in the draft.
function harbor(): MissionState {
  const meta = missions.find((x) => x.id === "harbor")!;
  const team = [
    roleFrom(T("orchestrator"), { id: "orchestrator", status: "waiting", task: "Waiting for you to approve the milestone" }),
    ...["lead", "implementor", "qa"].map((id) => roleFrom(T(id), { id, task: "Waiting for the first task" })),
  ];
  const engineer = team.find((r) => r.kind === "implementor")!.title;
  return {
    meta, phase: "plan-review", proposal: "milestone", brief: null, team,
    decisions: [], answers: {}, discussions: {},
    events: [
      { id: "he1", kind: "reply", time: "14:20", from: "Project Lead", body: `I'm set up in ${meta.repo} with the Architect, ${engineer} and QA Specialist. Tell me what you want to add or change, in your own words. I'll come back with a ticket, a milestone or a plan, with its numbers, and nobody writes code until you approve it.` },
      { id: "he2", kind: "you", time: "14:22", from: "You", body: meta.goal },
      { id: "he3", kind: "reply", time: "14:29", from: "Project Lead", body: "I read the code and worked this out with the Architect: it's a milestone, about a week of work. Change anything you like, then approve it. Nobody writes code until you do." },
    ],
    milestones: draft("milestone", meta.goal, engineer), estimate: estimateOf("milestone"), changeSets: [], history: [],
    paused: false, reviews: {}, catches: harborCatches(team), planNote: "", impacts: [], changes: [], planLog: [], unseen: ["plan", "catches"],
  };
}

function folio(): MissionState {
  return {
    meta: missions.find((x) => x.id === "folio")!, phase: "done",
    brief: { time: "Nov 19", title: "Shipped ++a day early++", body: "Your portfolio site went live on **Nov 19**. Lighthouse ++100++ on all four scores.", bullets: ["**5 case studies** published.", "Contact form ++verified end to end++."] },
    team: [roleFrom(T("orchestrator"), { id: "orchestrator", status: "idle", task: "Project complete" }), roleFrom(T("implementor"), { id: "implementor", status: "idle", task: "Project complete" })],
    decisions: [], answers: {}, discussions: {}, events: [],
    milestones: [{ id: "m1", title: "Site", due: "Nov 20", state: "done", tasks: [
      { id: "1.1", title: "Layout and case study template", owner: "Full-Stack Engineer", state: "done" },
      { id: "1.2", title: "Five case studies", owner: "Full-Stack Engineer", state: "done" },
      { id: "1.3", title: "Deploy", owner: "Full-Stack Engineer", state: "done" },
    ] }],
    changeSets: [], history: [
      { id: "fh1", date: "Nov 19", kind: "decision", title: "Shipped to production", summary: "You approved the release.", by: "You" },
      { id: "fh2", date: "Nov 12", kind: "scope", title: "Blog left out of the first release", summary: "Five case studies first. The blog can follow.", by: "You" },
      { id: "fh3", date: "Nov 10", kind: "deadline", title: "Deadline set: Nov 20", summary: "Plan approved with 1 milestone.", by: "You" },
    ],
    paused: false, reviews: {}, planNote: "Completed Nov 19.", impacts: [], changes: [], planLog: [{ id: "fv1", version: 1, date: "Nov 10 · 09:00", title: "Plan approved", by: "You", why: "1 milestone.", deltas: [] }], unseen: [],
  };
}

// The commits each sample project opened with, so its Changes tab has a history from the first look.
const withCommits = (m: MissionState): MissionState => ({ ...m, repoLog: clone(projectCommits[m.meta.id] ?? []), branchLog: clone(branchCommits) });

export const demoProjects = (): MissionState[] => [lumen(), atlas(), harbor(), folio()].map(withCommits);
export { roleFrom };
