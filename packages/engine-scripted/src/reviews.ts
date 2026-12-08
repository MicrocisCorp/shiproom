// How a review plays out over time in the script: each reviewer works down its checklist, the round closes
// into one list, the engineer lands one fix, and round 2 re-checks only what was not met. What a review is,
// and the rules it follows, are in @shiproom/protocol. In the real app each agent reports these steps.
import type { Fix, ListItem, Outcome, OwnerCall, Review, ReviewCheck, ReviewerRun, Reviews, Role, Unmet } from "@shiproom/protocol";
import { MAX_ROUNDS } from "@shiproom/protocol";
import { shaFor } from "./demo/repo";

const FIX_TICKS = 4; // pacing: how long the engineer takes on a list
const COORDINATOR = "Project Lead";

export interface Step {
  review: Review;
  events: { from: string; body: string }[];
  sent?: boolean; // the list went to the engineer
  landed?: Fix; // the engineer's one commit for the list
  met?: boolean; // every check met: the change can merge
  owner?: Unmet[]; // no round left: what is still not met goes to the owner as a decision
}

const names = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// One step for one reviewer: finish the check it is on and start its next one.
function advance(r: ReviewerRun): ReviewerRun {
  if (r.state !== "running" && r.state !== "queued") return r;
  const i = r.checks.findIndex((c) => c.state === "running");
  const next = r.checks.findIndex((c, j) => j > i && c.state === "queued");
  const checks = r.checks.map((c, j) => (j === i ? { ...c, state: c.outcome!.state, why: c.outcome!.why } : j === next ? { ...c, state: "running" as const } : c));
  return { ...r, checks, state: next === -1 ? "done" : "running" };
}

function send(rv: Review, task: string, who: { engineer: string; settler: string }): Step {
  const notMet = rv.reviewers.flatMap((r) => r.checks).filter((c) => c.state === "fail").length;
  const merged = rv.list.filter((i) => i.how === "merged").length;
  const settled = rv.list.filter((i) => i.how === "settled").length;
  const overlap = [merged && `merged ${plural(merged, "duplicate")}`, settled && `settled ${plural(settled, "disagreement")}`].filter(Boolean).join(" and ");
  return {
    review: { ...rv, stage: "fixing", wait: FIX_TICKS },
    sent: true,
    events: [{ from: COORDINATOR, body: `Round ${rv.round} on ${task} closed. ${plural(notMet, "not-met check")} from ${names(Array.from(new Set(rv.list.flatMap((i) => i.from))))} went to the ${who.engineer} once, as one list of ${rv.list.length}${overlap ? `: the ${who.settler} ${overlap} first` : ""}. No action needed from you.` }],
  };
}

function close(rv: Review, task: string, who: { engineer: string; settler: string }): Step {
  const failed = rv.reviewers.flatMap((r) => r.checks.filter((c) => c.state === "fail").map((c) => ({ r, c })));
  const ran = rv.reviewers.filter((r) => rv.ran.includes(r.roleId));
  if (!failed.length) {
    const met = ran.flatMap((r) => r.checks).filter((c) => c.state === "pass").length;
    return {
      review: { ...rv, stage: "met", list: rv.list.map((i) => ({ ...i, state: "met" })) },
      met: true,
      events: [{ from: COORDINATOR, body: rv.round === 1
        ? `Round 1 on ${task}: ${names(ran.map((r) => r.title))} checked commit ${rv.sha}. ++All ${met} checks met++.`
        : `Round ${rv.round} on ${task}: ${names(ran.map((r) => r.title))} re-checked only what was not met, on commit ${rv.sha}. ++All met++.` }],
    };
  }
  if (rv.round >= (rv.limit ?? MAX_ROUNDS)) return {
    review: { ...rv, stage: "owner", list: rv.list.map((i) => ({ ...i, state: i.checks.some((t) => failed.some(({ c }) => c.text === t)) ? "unmet" : "met" })) },
    owner: failed.map(({ r, c }) => ({ check: c.text, why: c.why ?? c.text, from: r.title })),
    events: [{ from: COORDINATOR, body: `${task} still has ${plural(failed.length, "check")} not met after round ${rv.round}. There is no round ${rv.round + 1}: I'm bringing it to you as a decision.` }],
  };
  const items: Omit<ListItem, "state">[] = (rv.round === 1 && rv.plan?.items) || failed.map(({ r, c }) => ({ text: c.why ?? c.text, from: [r.title], checks: [c.text], how: "single" }));
  const next: Review = { ...rv, list: items.map((i) => ({ ...i, state: "sent" })) };
  // Overlapping items wait one step while they are merged or settled; a list without overlap goes straight over.
  return next.list.some((i) => i.how !== "single") ? { review: { ...next, stage: "settling", wait: 1 }, events: [] } : send(next, task, who);
}

function land(rv: Review, task: string, engineer: string): Step {
  const first = rv.round === 1 ? rv.plan : undefined; // the script covers the first fix; later ones are plain
  const fix: Fix = first?.fix ?? { sha: shaFor(task + rv.round), message: `Fix ${plural(rv.list.length, "item")} from review round ${rv.round}`, add: 0, del: 0 };
  const again = rv.reviewers.filter((r) => r.checks.some((c) => c.state === "fail"));
  return {
    review: {
      ...rv, round: rv.round + 1, sha: fix.sha, stage: "reviewing", ran: again.map((r) => r.roleId),
      list: rv.list.map((i) => ({ ...i, state: "fixed" })),
      reviewers: rv.reviewers.map((r) => (!again.includes(r) ? r : {
        ...r, state: "queued",
        checks: r.checks.map((c) => (c.state !== "fail" ? c : {
          ...c, state: "queued", why: undefined,
          outcome: first?.still?.[c.text] ? { state: "fail", why: first.still[c.text] } : { state: "pass", why: first?.after?.[c.text] ?? `Met on ${fix.sha}.` },
        })),
      })),
    },
    landed: fix,
    events: [{ from: engineer, body: `Fixed ${rv.list.length === 1 ? "the item" : `all ${rv.list.length} items`} from round ${rv.round} on ${task} in one commit, ${fix.sha}. Round ${rv.round + 1} re-checks only what was not met.` }],
  };
}

// The owner's answer when a change is still not met after the last round. "again": the remaining items go to
// the engineer once more and one more round is allowed. "accept": it merges with those checks not met.
// ("drop" closes the change, so there is no review left to return.)
export function ownerCall(rv: Review, call: Exclude<OwnerCall, "drop">): Review {
  const failed = rv.reviewers.flatMap((r) => r.checks.filter((c) => c.state === "fail").map((c) => ({ r, c })));
  if (call === "accept") return { ...rv, stage: "met", waived: failed.length };
  return {
    ...rv, stage: "fixing", wait: FIX_TICKS, limit: rv.round + 1,
    list: failed.map(({ r, c }) => ({ text: c.why ?? c.text, from: [r.title], checks: [c.text], how: "single", state: "sent" })),
  };
}

// Advance a change's review by one step. Returns the same review when nothing moved.
export function tick(rv: Review, task: string, who: { engineer: string; settler: string }): Step {
  if (rv.stage === "met" || rv.stage === "owner") return { review: rv, events: [] };
  if (rv.stage !== "reviewing") {
    if (rv.wait > 1) return { review: { ...rv, wait: rv.wait - 1 }, events: [] };
    return rv.stage === "settling" ? send(rv, task, who) : land(rv, task, who.engineer);
  }
  const reviewers = rv.reviewers.map(advance);
  const next = { ...rv, reviewers };
  return reviewers.some((r) => r.state === "running" || r.state === "queued") ? { review: next, events: [] } : close(next, task, who);
}
// ---------- seeds ----------

type Script = Record<string, Outcome>;

// A reviewer part-way through its checklist: checks before `at` are decided, the one at `at` is running.
const run = (role: Role | undefined, script: Script, at = Infinity): ReviewerRun | null => {
  if (!role) return null;
  const checks: ReviewCheck[] = role.checks.map((text, i) => {
    const outcome = script[text] ?? { state: "pass" as const };
    if (i < at) return { text, state: outcome.state, why: outcome.why, outcome };
    return { text, state: i === at ? "running" : "queued", outcome };
  });
  return { roleId: role.id, title: role.title, state: at < role.checks.length ? "running" : "done", checks };
};

export function seedReviews(team: Role[]): Reviews {
  const arch = team.find((r) => r.templateId === "lead");
  const qa = team.find((r) => r.templateId === "qa");
  const ux = team.find((r) => r.templateId === "ux");
  const review = (rs: (ReviewerRun | null)[], rest: Omit<Review, "reviewers" | "ran" | "wait" | "list"> & Partial<Pick<Review, "wait" | "list">>): Review => {
    const reviewers = rs.filter(Boolean) as ReviewerRun[];
    return { wait: 0, list: [], ...rest, reviewers, ran: reviewers.map((r) => r.roleId) };
  };
  const decodedTwice: Omit<ListItem, "state"> = {
    text: "Audio is decoded twice: once in load.ts to read the duration, again in player.ts. Return the decoded buffer and reuse it.",
    where: "src/audio/load.ts:41", from: [arch?.title ?? "Architect"], checks: ["No performance regression on the main path"], how: "single",
    later: { hours: 6, usd: 38, basis: "Once 2.4 and 3.2 build on the loader, removing the second decode means re-testing all three." },
  };
  return {
    // 2.3: round 1 closed with one item from the Architect. The engineer is on the fix now. The fix removes the
    // second decode but the lesson still opens over budget, so round 2 fails and it goes to the owner.
    c1: review([
      run(arch, {
        "No performance regression on the main path": { state: "fail", why: "Audio is decoded twice (src/audio/load.ts line 41, then player.ts). Costs 180 ms every time a lesson opens." },
        "Errors are handled and reported, never swallowed": { state: "pass", why: "Missing timings return failure(\"timings-missing\") and reach Sentry." },
        "Cost per user within budget at the planned scale": { state: "pass", why: "Audio is recorded once and cached; no per-open cost." },
      }),
      run(qa, {
        "Every changed line is needed by the task": { state: "pass", why: "All 42 changed lines map to 2.3." },
        "Inputs validated; no secrets in code or logs": { state: "pass", why: "assertLessonId and joinInside keep reads inside the lessons folder." },
      }),
      run(ux, { "Feedback within 100 ms for every action": { state: "pass", why: "Suggestion: show lesson text while audio loads." }, "Empty, loading and error states designed": { state: "skip", why: "No new screens." } }),
    ], {
      round: 1, sha: "b7d0f13", stage: "fixing", wait: 6, list: [{ ...decodedTwice, state: "sent" }],
      plan: {
        items: [decodedTwice],
        fix: { sha: "e41c9a2", message: "Reuse decoded buffer for duration (round 1: 1 item)", add: 6, del: 9 },
        still: { "No performance regression on the main path": "Decoded once now, but a lesson still opens 60 ms over the 180 ms budget on the slowest test phone: the buffer is copied when it is handed to the player (src/audio/player.ts)." },
      },
    }),
    // 2.4: round 1 is running. QA and UI/UX are both still checking the same commit; the Architect is done.
    // QA and UI/UX will find the same rewind bug, and ask for opposite things about the update interval.
    c3: review([
      run(arch, { "Module boundaries and data model unchanged, or flagged": { state: "pass", why: "Word clock stays inside src/player." } }),
      run(qa, {
        "Every changed line is needed by the task": { state: "fail", why: "setProgressUpdateIntervalAsync(16) on line 19 is an unexplained number the task doesn't ask for. Remove it or justify it." },
        "Tests cover the change and its edge cases": { state: "fail", why: "No test for seeking backwards: useWordClock.ts never resets last.current, so the highlight sticks after a rewind." },
      }, 2),
      run(ux, {
        "Empty, loading and error states designed": { state: "skip", why: "No new screens." },
        "Feedback within 100 ms for every action": { state: "fail", why: "After dragging back, the highlight stays on the old word (recording, 0:14). Everywhere else it lands within 40 ms of the voice, which needs the 16 ms updates: keep them." },
      }, 1),
    ], {
      round: 1, sha: "9c33e70", stage: "reviewing",
      plan: {
        items: [
          {
            text: "The highlight sticks after a rewind: last.current is never reset when the position goes backwards. Fix it and add a test that seeks to 0 and expects word 0.",
            where: "src/player/useWordClock.ts:17", from: [qa?.title ?? "QA Specialist", ux?.title ?? "UI/UX Specialist"], how: "merged",
            checks: ["Tests cover the change and its edge cases", "Feedback within 100 ms for every action"],
            later: { hours: 4, usd: 26, basis: "Found in the beta, it means a bug report, a fix and a new build for every tester." },
          },
          {
            text: "The 16 ms update interval: QA asked to remove it as unexplained, UI/UX asked to keep it because the highlight needs it to stay within 40 ms of the voice.",
            where: "src/player/useWordClock.ts:19", from: [qa?.title ?? "QA Specialist", ux?.title ?? "UI/UX Specialist"], how: "settled",
            checks: ["Every changed line is needed by the task"],
            ruling: "Keep 16 ms: staying on the voice is the point of this task. Name the constant, say why in one line, and test that the highlight lands within one frame.",
          },
        ],
        fix: { sha: "4d7a1e8", message: "Reset the word clock on rewind; name and test the 16 ms interval (round 1: 2 items)", add: 31, del: 4 },
        after: {
          "Every changed line is needed by the task": "The interval is a named constant with its reason and a test.",
          "Tests cover the change and its edge cases": "New test seeks to 0 and gets word 0; 27 passing.",
          "Feedback within 100 ms for every action": "After a rewind the highlight moves within one frame (new recording, 0:09).",
        },
      },
    }),
    // 2.2 follow-up: round 1 closed with nothing to send.
    c2: review([
      run(qa, { "Every changed line is needed by the task": { state: "pass", why: "New NextLessonCard component only; old grid removed, not left behind." } }),
      run(ux, { "Primary action is obvious on every screen": { state: "pass", why: "Continue card is 320 × 120 pt, the only big action." } }),
    ], { round: 1, sha: "d0a4417", stage: "met" }),
  };
}
