import { describe, expect, it } from "vitest";
import { isFact, type Fact, type Member } from "./facts";
import { currentFeatureCheck, readCall } from "@shiproom/protocol";
import { elapsedMinutes } from "./team";
import { fold } from "./view";

const person = (id: string, title: string, kind: Member["kind"], checks: string[] = []): Member =>
  ({ id, name: "", title, kind, focus: "", provider: "claude", model: "opus-5.5", trigger: "", rules: [], checks });
const lead = person("orchestrator", "Project Lead", "orchestrator");
const engineer = person("eng-1", "Full-Stack Engineer", "implementor");
const qa = person("qa-1", "QA Specialist", "reviewer", ["Tests cover the change", "Every changed line is needed"]);
const ux = person("ux-1", "UI/UX Specialist", "reviewer", ["Empty and error states designed"]);
const T0 = new Date(2026, 11, 4, 9, 0).getTime(); // a Friday
const at = (min: number) => T0 + min * 60_000;
const created: Fact = { type: "created", at: T0, id: "p1", name: "Field Notes", repo: "~/Code/field-notes", folder: "/Users/me/Code/field-notes", fresh: false, team: [lead, engineer, qa, ux], permission: "ask" };
const SHA1 = "1111111aaaaaaa", SHA2 = "2222222bbbbbbb", BASE = "0000000ccccccc";

const proposed: Fact = {
  type: "proposed", at: at(1), role: "orchestrator", shape: "milestone", title: "Offline reading", summary: "Lessons open without a network.", days: 2,
  milestones: [{ id: "m1", title: "Offline", tasks: [{ id: "1.1", title: "Cache lessons", detail: "Store each lesson.", owner: "eng-1" }, { id: "1.2", title: "Offline banner", detail: "Show it.", owner: "eng-1" }] }],
};
const approved: Fact = { type: "approved", at: at(2), branch: "shiproom/field-notes/main", base: BASE };
const started: Fact = { type: "task-started", at: at(3), task: "1.1", role: "eng-1", branch: "shiproom/field-notes/1.1-cache-lessons", worktree: "/w/p1/1.1", base: BASE };
const submitted: Fact = {
  type: "submitted", at: at(20), task: "1.1", role: "eng-1", sha: SHA1, base: BASE, message: "Cache lessons after first open", summary: "Lessons are stored on first open.",
  files: [{ path: "src/cache.ts", add: 12, del: 1, diff: [{ kind: "hunk", s: "@@ -1 +1,12 @@" }, { n: 1, kind: "add", s: "export const cache = new Map();" }] }],
};
const round1: Fact = { type: "round-started", at: at(21), task: "1.1", round: 1, sha: SHA1, reviewers: [{ role: "qa-1", checks: qa.checks }, { role: "ux-1", checks: ux.checks }] };
const qaFails: Fact = {
  type: "reviewed", at: at(25), task: "1.1", round: 1, role: "qa-1",
  checks: [{ check: "Tests cover the change", met: false, why: "No test for an evicted lesson.", where: "src/cache.ts:1", later: { hours: 3, usd: 12, basis: "A bug report and a new build." } }, { check: "Every changed line is needed", met: true }],
};
const uxPasses: Fact = { type: "reviewed", at: at(26), task: "1.1", round: 1, role: "ux-1", checks: [{ check: "Empty and error states designed", met: true }] };
const listSent: Fact = { type: "list-sent", at: at(27), task: "1.1", round: 1, items: [{ text: "Add a test for an evicted lesson.", where: "src/cache.ts:1", from: ["QA Specialist"], checks: ["Tests cover the change"], how: "single" }] };

describe("the team's work, worked out from its facts", () => {
  it("restores a missing review estimate from the lead without replacing a reviewer estimate", () => {
    const first = [created, proposed, approved, started, submitted, round1];
    const legacy: Fact = { ...qaFails, checks: qaFails.checks.map(c => ({ ...c, later: undefined })) };
    const estimate: Fact = { type: "catch-estimated", at: at(28), id: "catch-1.1-qa-1-0", later: { hours: 0.2, usd: 0.36, basis: "One agent diagnosis and a focused test, assuming 12k tokens at $30 per million." } };
    expect(isFact(estimate)).toBe(true);
    expect(fold([...first, legacy, estimate, estimate])!.mission.catches).toMatchObject([{ later: estimate.later, estimatedByLead: true }]);
    expect(fold([...first, qaFails, estimate])!.mission.catches![0].later).toEqual(qaFails.checks[0].later);
  });

  it("preserves a live sensitivity estimate through the tool, log and decision card model", () => {
    const options = ["current", "cache"].map(id => ({ id, label: id, detail: "details", tradeoff: "trade-off" }));
    const impact = { basis: "Monthly price per request", baseline: "current",
      inputs: [{ id: "volume", label: "Monthly requests", format: "int", value: 10, min: 1, max: 100, step: 1 }],
      metrics: [{ id: "monthly", label: "Monthly cost", perspective: "Operating cost", format: "money", better: "lower",
        formula: { current: "0 + (2 * volume)", cache: "10 + (1 * volume)" } }] };
    const input = { kind: "architecture", title: "Cache requests", question: "Cache?", context: "Compare cost", options, recommended: "cache", impact };
    const call = readCall("raise_decision", input);
    expect(call).toHaveProperty("call");
    if (!("call" in call) || call.call.name !== "raise_decision") throw new Error("decision rejected");
    const saved = JSON.parse(JSON.stringify({ type: "decision-raised", at: at(1), id: "d1", role: lead.id, ...call.call.input }));
    expect(isFact(saved)).toBe(true);
    const model = fold([created, saved])!.mission.decisions[0].model!;
    const decided = { type: "decided", at: at(2), id: "d1", option: "cache", assumptions: { volume: 80 } } as const;
    expect(isFact(decided)).toBe(true);
    expect(isFact({ ...decided, assumptions: { volume: "unknown" } })).toBe(false);
    expect(fold([created, saved, JSON.parse(JSON.stringify(decided))])!.mission.history[0].assumptions).toEqual({ volume: 80 });
    expect(model.basis).toBe(impact.basis);
    expect(model.metrics[0].formula.current).toBe("0 + (2 * volume)");
    expect(model.metrics[0].formula.cache).toBe("10 + (1 * volume)");
    impact.metrics[0].formula.current = "sum([1,2])";
    expect(readCall("raise_decision", input)).toHaveProperty("wrong");
    expect(isFact({ ...saved, impact })).toBe(false);
  });

  it("reads back every team fact it writes", () => {
    for (const f of [proposed, approved, started, submitted, round1, qaFails, uxPasses, listSent]) expect(isFact(f)).toBe(true);
    expect(isFact({ ...submitted, sha: "not a sha" })).toBe(false);
    expect(isFact({ ...started, worktree: "relative/path" })).toBe(false);
  });

  it("shows a proposal for the owner to approve, with its tasks and owners", () => {
    const p = fold([created, proposed])!;
    expect(p.mission.phase).toBe("plan-review");
    expect(p.mission.proposal).toBe("milestone");
    expect(p.mission.meta).toMatchObject({ goal: "Offline reading", deadline: "", needsYou: 1 });
    expect(p.mission.estimate).toBeUndefined();
    expect(p.mission.milestones[0].tasks.map((t) => [t.id, t.title, t.owner, t.state])).toEqual([["1.1", "Cache lessons", "Full-Stack Engineer", "todo"], ["1.2", "Offline banner", "Full-Stack Engineer", "todo"]]);
    expect(p.work.proposal).toMatchObject({ role: "orchestrator", shape: "milestone" });
  });

  it("reopens older approved milestones with only deadlines set by the owner", () => {
    const old = { ...proposed, days: 8 };
    const replay = (edits: Fact[]) => fold([created, old, ...edits, approved, started])!.mission;
    expect(replay([]).milestones[0].due).toBe("");
    const edited: Fact = { type: "plan-edited", at: at(1), milestones: proposed.milestones, deadline: "Dec 16" };
    expect(replay([edited, old]).milestones[0].due).toBe("Dec 16");
  });

  it("restores milestone-specific dates and clears inherited deadlines on replay", () => {
    const milestones = [{ ...proposed.milestones[0], due: "Feb 12" }, { id: "next", title: "Later", tasks: [] }];
    const edit: Fact = { type: "plan-edited", at: at(2), milestones, deadline: "Mar 1, 2028", daysLeft: 44 };
    const saved = fold([created, proposed, edit])!.mission;
    expect(saved.meta).toMatchObject({ deadline: "Mar 1, 2028", daysLeft: 44 });
    expect(saved.milestones.map(ms => ms.due)).toEqual(["Feb 12", "Mar 1, 2028"]);
    const cleared = fold([created, proposed, edit, { ...edit, deadline: "", daysLeft: 0 }])!.mission;
    expect(cleared.milestones.map(ms => ms.due)).toEqual(["Feb 12", ""]);
    expect(cleared.milestones[1].state).toBe("todo");
  });

  it("keeps agent runtime separate from approval waits and owner deadlines", () => {
    const { days, ...fields } = proposed as Extract<Fact, { type: "proposed"; days: number }>;
    const proposal = { ...fields, minutes: 75 };
    expect(isFact(proposal)).toBe(true);
    expect(isFact(fields)).toBe(false);
    expect(isFact({ ...fields, minutes: -5 })).toBe(false);
    const mission = fold([created, proposal])!.mission;
    expect(mission.estimate?.span).toBe("1 hr 15 min");
    expect(mission.meta.deadline).toBe("");
    const later = fold([created, proposal, { type: "plan-edited", at: at(2), milestones: fields.milestones, deadline: "Dec 9" }, { ...approved, at: at(1500) }])!.mission;
    expect(later.meta.deadline).toBe("Dec 9");
    expect(later.estimate).toEqual(mission.estimate);
  });

  it("starts work once approved, and an approved plan is not replaced by a later proposal", () => {
    const p = fold([created, proposed, approved, started, { ...proposed, at: at(4), title: "Something else" }])!;
    expect(p.mission.phase).toBe("active");
    expect(p.mission.meta.needsYou).toBe(0);
    expect(p.mission.meta.goal).toBe("Offline reading");
    expect(p.mission.milestones[0].tasks[0].branch).toBe(started.branch);
    expect(p.work.tasks["1.1"]).toMatchObject({ state: "active", branch: "shiproom/field-notes/1.1-cache-lessons", worktree: "/w/p1/1.1" });
    expect(p.mission.team.find((r) => r.id === "eng-1")).toMatchObject({ status: "working", task: "1.1 Cache lessons", branch: "shiproom/field-notes/1.1-cache-lessons" });
    expect(p.mission.events.map((e) => [e.from, e.body])).toEqual([
      ["You", "Finished work is merged into `shiproom/field-notes/main`. Your own branch is not touched."],
      ["Full-Stack Engineer", "Started 1.1 Cache lessons on `shiproom/field-notes/1.1-cache-lessons`."],
    ]);
  });

  it("follows a review round: each reviewer's checks, the catch, and the one list for the engineer", () => {
    const p = fold([created, proposed, approved, started, submitted, round1, qaFails])!;
    const rv = p.mission.reviews["cs-1.1"];
    expect(rv).toMatchObject({ round: 1, sha: "1111111", stage: "reviewing", ran: ["qa-1", "ux-1"] });
    expect(rv.reviewers.map((r) => [r.title, r.state, r.checks.map((c) => c.state)])).toEqual([["QA Specialist", "done", ["fail", "pass"]], ["UI/UX Specialist", "running", ["running"]]]);
    expect(p.mission.changeSets[0]).toMatchObject({ id: "cs-1.1", task: "1.1 Cache lessons", state: "reviewing", reviews: [{ role: "QA Specialist", verdict: "changes" }, { role: "UI/UX Specialist", verdict: "pending" }] });
    expect(p.mission.changeSets[0].files[0].notes).toEqual([{ role: "QA Specialist", line: 1, severity: "medium", text: "No test for an evicted lesson.", failsCheck: "Tests cover the change", status: "open" }]);
    expect(p.mission.catches).toEqual([expect.objectContaining({ by: ["QA Specialist"], in: "Full-Stack Engineer", stage: "review", task: "1.1", what: "No test for an evicted lesson.", state: "open", later: { hours: 3, usd: 12, basis: "A bug report and a new build." } })]);

    const sent = fold([created, proposed, approved, started, submitted, round1, qaFails, uxPasses, listSent])!;
    expect(sent.work.tasks["1.1"]).toMatchObject({ state: "fixing", list: [expect.objectContaining({ text: "Add a test for an evicted lesson." })] });
    expect(sent.mission.reviews["cs-1.1"]).toMatchObject({ stage: "fixing", list: [expect.objectContaining({ state: "sent" })] });
    expect(sent.mission.events.at(-1)).toMatchObject({ from: "Project Lead", body: "Round 1 on 1.1 closed. 1 not-met check from QA Specialist went to the Full-Stack Engineer once, as one list of 1." });
  });

  it("re-checks only what was not met in round 2, then merges and counts the catch as fixed", () => {
    const fix: Fact = { ...submitted, at: at(40), sha: SHA2, base: BASE, message: "Test an evicted lesson", summary: "Added the test.", answers: [{ item: 1, fixed: true }] };
    const round2: Fact = { type: "round-started", at: at(41), task: "1.1", round: 2, sha: SHA2, reviewers: [{ role: "qa-1", checks: ["Tests cover the change"] }] };
    const met: Fact = { type: "reviewed", at: at(45), task: "1.1", round: 2, role: "qa-1", checks: [{ check: "Tests cover the change", met: true }] };
    const merged: Fact = { type: "merged", at: at(46), task: "1.1", sha: "3333333ddddddd", into: "shiproom/field-notes/main" };
    const p = fold([created, proposed, approved, started, submitted, round1, qaFails, uxPasses, listSent, fix, round2, met, merged])!;
    const rv = p.mission.reviews["cs-1.1"];
    expect(rv.reviewers.map((r) => [r.title, r.checks.map((c) => c.state)])).toEqual([["UI/UX Specialist", ["pass"]], ["QA Specialist", ["pass"]]]);
    expect(rv).toMatchObject({ round: 2, stage: "met", ran: ["qa-1"] });
    expect(p.mission.catches?.[0]).toMatchObject({ state: "fixed", then: "Fixed before the merge" });
    expect(p.mission.repoLog?.[0]).toMatchObject({ sha: "3333333", message: "Merge 1.1 Cache lessons", author: "Project Lead" });
    expect(p.mission.milestones[0].tasks.map((t) => t.state)).toEqual(["done", "todo"]);
    expect(p.mission.meta.progress).toBe(0.5);
    expect(p.mission.events.find((e) => e.id.startsWith("submit-1.1-") && e.at === at(40))?.body).toBe("Answered the list from round 1 on 1.1 in one commit, `2222222`: 1 of 1 fixed. Added the test.");
  });

  it("brings a review the plan cannot settle to the owner, and an answer of one more round allows it", () => {
    const raised: Fact = {
      type: "decision-raised", at: at(50), id: "d1", role: "orchestrator", kind: "review", title: "1.1 still not met", question: "What now?", context: "One check is still not met.", task: "1.1", recommended: "again",
      options: [{ id: "again", label: "One more round", detail: "d", tradeoff: "t" }, { id: "accept", label: "Merge it as it is", detail: "d", tradeoff: "t" }, { id: "drop", label: "Drop the change", detail: "d", tradeoff: "t" }],
    };
    const p = fold([created, proposed, approved, started, submitted, round1, qaFails, uxPasses, listSent, { ...round1, round: 2, at: at(48) }, raised])!;
    expect(p.work.tasks["1.1"].state).toBe("owner");
    expect(p.mission.decisions[0]).toMatchObject({ id: "d1", raisedBy: "Project Lead", blocks: "1.1 Cache lessons", at: at(50) });
    expect(p.mission.meta.needsYou).toBe(1);
    const answered = fold([created, proposed, approved, started, submitted, round1, qaFails, uxPasses, listSent, { ...round1, round: 2, at: at(48) }, raised, { type: "decided", at: at(51), id: "d1", option: "again" }])!;
    expect(answered.work.tasks["1.1"].limit).toBe(3);
    expect(answered.mission.answers).toEqual({ d1: "again" });
    expect(answered.mission.meta.needsYou).toBe(0);
    // An answer that is not one of the options, or a second answer, changes nothing.
    const twice = fold([created, proposed, approved, raised, { type: "decided", at: at(51), id: "d1", option: "accept" }, { type: "decided", at: at(52), id: "d1", option: "drop" }, { type: "decided", at: at(53), id: "d9", option: "x" }])!;
    expect(twice.mission.answers).toEqual({ d1: "accept" });
  });

  it("shows every task as a ticket with where it stands, and nothing dropped goes missing", () => {
    const raised: Fact = {
      type: "decision-raised", at: at(50), id: "review-1.1-2", role: "orchestrator", kind: "review", title: "1.1 still not met", question: "What now?", context: "c", task: "1.1", recommended: "again",
      options: [{ id: "again", label: "a", detail: "d", tradeoff: "t" }, { id: "accept", label: "b", detail: "d", tradeoff: "t" }, { id: "drop", label: "c", detail: "d", tradeoff: "t" }],
    };
    const ticket = (facts: Fact[]) => fold([created, proposed, approved, started, ...facts])!.mission.milestones[0].tasks[0];
    expect(ticket([])).toMatchObject({ state: "active" });
    expect(ticket([submitted, round1])).toMatchObject({ state: "review", note: undefined });
    expect(ticket([submitted, round1, qaFails, uxPasses, listSent])).toMatchObject({ state: "active", note: "Fixing 1 item from review round 1" });
    expect(ticket([submitted, round1, qaFails, uxPasses, listSent, { ...round1, round: 2, at: at(48) }])).toMatchObject({ state: "review", note: "Review round 2" });
    expect(ticket([submitted, round1, qaFails, uxPasses, listSent, { ...round1, round: 2, at: at(48) }, raised])).toMatchObject({ state: "blocked", note: "Waiting for your decision", waitsOn: { decision: "review-1.1-2" } });
    expect(ticket([{ type: "task-blocked", at: at(9), task: "1.1", why: "Its tool stopped." }])).toEqual({ id: "1.1", branch: started.branch, title: "Cache lessons", detail: "Store each lesson.", owner: "Full-Stack Engineer", state: "blocked", note: "Its tool stopped." });
    const dropped = fold([created, proposed, approved, started, submitted, { type: "task-dropped", at: at(60), task: "1.1" }])!;
    expect(dropped.mission.milestones[0].tasks[0]).toMatchObject({ state: "dropped", note: "Dropped on your decision. Its work is kept on shiproom/field-notes/1.1-cache-lessons" });
    expect(dropped.mission.events.at(-1)!.body).toBe("1.1 is dropped. Nothing on it is lost: its work is kept on `shiproom/field-notes/1.1-cache-lessons`, not merged.");
    expect(dropped.mission.phase).toBe("active"); // 1.2 is still to do
  });

  it("counts concurrent engineers once and adds sequential milestones in elapsed minutes", () => {
    const task = (owner: string, minutes: number) => ({ ...proposed.milestones[0].tasks[0], owner, minutes });
    expect(elapsedMinutes([
      { id: "1", title: "Build", tasks: [task("A", 20), task("B", 30), task("A", 5)] },
      { id: "2", title: "Integrate", tasks: [task("B", 10)] },
    ])).toBe(40);
  });
});

it("keeps the original evidence when the owner revises a requirement", () => {
  const requirement = { id: "FR-1", text: "Open cached lessons", sourcePath: "specs/001/spec.md", sourceQuote: "Open cached lessons" };
  const criterion = "FR-1 · Open cached lessons";
  const plan: Fact = { ...proposed, requirements: [requirement], milestones: proposed.milestones.map(ms =>
    ({ ...ms, tasks: ms.tasks.map(t => ({ ...t, requirements: [criterion] })) })) };
  const check = { run: "1", requirement: "FR-1", wording: requirement.text, role: qa.id, reviewer: qa.title, sha: "1".repeat(40) };
  const facts: Fact[] = [created, plan, approved, started, submitted,
    { ...round1, reviewers: [{ role: qa.id, checks: [criterion] }] },
    { ...qaFails, checks: [{ check: criterion, met: true, why: "Read the cached lesson offline." }] },
    { type: "feature-check", at: at(30), check: { ...check, status: "checking" } },
    { type: "feature-check", at: at(31), check: { ...check, status: "verified", evidence: "Tested offline" } },
    { type: "decision-raised", at: at(32), id: "rev", role: lead.id, kind: "scope", title: "Offline expiry", question: "Expire cached lessons?", context: "Cache behavior changes.",
      options: [{ id: "adopt", label: "Adopt", detail: "Expire", tradeoff: "Refresh weekly" }, { id: "keep", label: "Keep", detail: "Keep cached", tradeoff: "Use existing copies" }],
      recommended: "adopt", amendment: { id: "FR-1", before: requirement.text, after: "Expire cached lessons after seven days", accept: "adopt" } }];
  expect(facts.every(isFact)).toBe(true);
  const decide = (option: string) => fold([...facts, { type: "decided", at: at(33), id: "rev", option }])!.mission;
  expect(decide("keep").requirements).toEqual([requirement]);
  const amended = decide("adopt");
  expect(amended.milestones[0].tasks[0].requirements).toEqual(["FR-1 · Expire cached lessons after seven days"]);
  expect(amended.milestones[0].tasks[0].requirementEvidence?.[0].requirement).toBe(criterion);
  expect(amended.requirements?.[0].decisionIds).toEqual(["rev"]);
  expect(currentFeatureCheck(amended, amended.requirements![0])).toBeUndefined();
  expect(currentFeatureCheck(decide("keep"), requirement)?.status).toBe("verified");
  expect(currentFeatureCheck({ ...decide("keep"), assembledSha: "2".repeat(40) }, requirement)).toBeUndefined();
  expect(currentFeatureCheck(amended, { ...requirement, revision: 3 })).toBeUndefined();
  expect(amended.featureChecks?.[0]).toMatchObject({ wording: requirement.text, status: "verified", sha: check.sha });
});
