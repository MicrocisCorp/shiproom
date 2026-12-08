// Reviews run in rounds, so feedback reaches the Full-Stack Engineer once, not once per reviewer.
//   1. Every reviewer checks the same commit at the same time, each against its own checklist
//      (from its profile on the Team tab). Nothing is sent while anyone is still checking.
//   2. The round closes. Everything not met becomes one list. Where two reviewers' items touch the same
//      lines, the Architect merges the duplicate or settles the disagreement first, so the engineer never
//      receives two instructions that pull apart.
//   3. One fix, one commit, answering every item.
//   4. Round 2 re-checks only what was not met. Still not met after that: the owner decides (decision 4):
//      one more fix round, merge it as it is, or drop the change.
import type { Estimate } from "@shiproom/domain";
import type { Commit } from "./repo";

export const MAX_ROUNDS = 2;

export type CheckState = "queued" | "running" | "pass" | "fail" | "skip";
export type Outcome = { state: "pass" | "fail" | "skip"; why?: string };
export interface ReviewCheck { text: string; state: CheckState; why?: string; outcome?: Outcome }
export interface ReviewerRun { model?: string; roleId: string; title: string; state: "queued" | "running" | "done"; checks: ReviewCheck[] }

// One entry on the list the engineer receives. "merged": two reviewers found the same cause.
// "settled": two reviewers asked for opposite things and the ruling says which way it goes.
export interface ListItem {
  text: string;
  where?: string;
  from: string[];
  checks: string[];
  how: "single" | "merged" | "settled";
  ruling?: string;
  later?: Estimate; // the reviewer's estimate of what this would have cost if found after merge
  state: "sent" | "fixed" | "met" | "unmet"; // unmet: fixed, re-checked, and still not met
}
export type Fix = Omit<Commit, "author" | "time">;

export interface Review {
  reviewers: ReviewerRun[];
  round: number;
  sha: string; // the commit every reviewer in this round checks
  stage: "reviewing" | "settling" | "fixing" | "met" | "owner";
  wait: number; // ticks left in a timed stage
  ran: string[]; // reviewers checking in this round; round 2 re-runs only those with something not met
  list: ListItem[]; // the one list from the round that last closed
  limit?: number; // the last round allowed: MAX_ROUNDS, or one more each time the owner allows another
  waived?: number; // checks still not met that the owner chose to merge with
  // What the agents will report as the round plays out (the mock's script). `still`: checks the first fix
  // does not satisfy, by check text, with what the reviewer finds on the re-check.
  plan?: { items: Omit<ListItem, "state">[]; fix: Fix; after?: Record<string, string>; still?: Record<string, string> };
}
export type Reviews = Record<string, Review>; // by change set id

export interface Unmet { check: string; why: string; from: string }
export type OwnerCall = "again" | "accept" | "drop";

export const summary = (rv: Review) => {
  const checks = rv.reviewers.flatMap((r) => r.checks);
  const ran = rv.reviewers.filter((r) => rv.ran.includes(r.roleId));
  return {
    failed: checks.filter((c) => c.state === "fail").length,
    passed: checks.filter((c) => c.state === "pass").length,
    total: checks.filter((c) => c.state !== "skip").length,
    checking: ran.filter((r) => r.state === "running" || r.state === "queued").length,
    done: ran.filter((r) => r.state === "done").length,
    ran: ran.length,
  };
};
