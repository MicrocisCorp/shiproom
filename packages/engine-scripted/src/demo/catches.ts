// The sample projects' catches. What a catch is, and how catches are added up, lives in @shiproom/domain.
import type { Catch } from "@shiproom/domain";
import type { Role } from "@shiproom/protocol";

// The mock projects' catches. Each project is in a different situation, so the tab can be seen with a long
// list (Lumen Reading), with one still open on a project at risk (Atlas), and with a single catch made in a
// plan that has not been approved yet (Harbor Invoices). Portfolio site has no reviewer, and so no catches.
const titles = (team: Role[]) => {
  const t = (id: string, fallback: string) => team.find((r) => r.templateId === id)?.title ?? fallback;
  return {
    arch: t("lead", "Architect"), qa: t("qa", "QA Specialist"), ux: t("ux", "UI/UX Specialist"),
    lead: team.find((r) => r.kind === "orchestrator")?.title ?? "Project Lead",
    eng: team.find((r) => r.kind === "implementor")?.title ?? "Full-Stack Engineer",
  };
};

export function seedCatches(team: Role[]): Catch[] {
  const { arch, qa, ux, lead, eng } = titles(team);
  return [
    {
      id: "k1", time: "Nov 24 · 10:12", by: [qa], in: lead, stage: "plan", task: "1.2",
      what: "The plan kept the parent's sign-in session in plain app storage. It belongs in the phone's secure store.",
      state: "fixed", then: "The plan was changed before 1.2 started.",
      later: { hours: 5, usd: 31, basis: "Sign-in, its tests and a migration for sessions already saved would have been redone." },
    },
    {
      id: "k2", time: "Nov 25 · 15:40", by: [ux], in: eng, stage: "review", task: "2.2",
      what: "On small phones the Continue card sat below the fold, so the main action could not be seen without scrolling.",
      state: "fixed", then: "Fixed in commit d0a4417.",
      later: { hours: 3, usd: 18, basis: "The picker layout and its screenshots would have been reworked after the beta build." },
    },
    {
      id: "k3", time: "13:52", by: [arch], in: eng, stage: "review", task: "2.3", csId: "c1",
      what: "Audio is decoded twice, once to read the duration and again to play it. It costs 180 ms every time a lesson opens.",
      state: "open", then: `With the ${eng} now, in round 1's list.`,
      later: { hours: 6, usd: 38, basis: "Once 2.4 and 3.2 build on the loader, removing the second decode means re-testing all three." },
    },
    {
      id: "k4", time: "14:02", by: [arch], in: lead, stage: "update",
      what: "The update said 2.3 was ready to merge. One check was still not met.",
      state: "fixed", then: "Corrected before it was sent.",
    },
  ];
}

export function atlasCatches(team: Role[]): Catch[] {
  const { arch, qa, lead, eng } = titles(team);
  return [
    {
      id: "ak1", time: "Nov 20 · 15:10", by: [arch], in: lead, stage: "plan",
      what: "The plan ran the backfill and the cutover in the same window. A backfill that failed would have blocked the rollback.",
      state: "fixed", then: "The plan was changed before work started: the backfill finishes first.",
      later: { hours: 12, usd: 85, basis: "The cutover runbook, the rollback and their rehearsals would have been redone after a failed cutover night." },
    },
    {
      id: "ak2", time: "Nov 26 · 11:25", by: [qa], in: eng, stage: "review", task: "1.1",
      what: "Endpoint 14 returned amounts as decimals in v2. v1 sends whole cents, and billing clients add them up as whole numbers.",
      state: "fixed", then: "Fixed in commit 7be21c4.",
      later: { hours: 9, usd: 64, basis: "The endpoint, its shadow tests and a correction for every invoice already read through v2 would have been redone." },
    },
    {
      id: "ak3", time: "13:36", by: [arch, qa], in: eng, stage: "review", task: "2.1",
      what: "The backfill saves one row at a time. That is why it runs at 40% of the planned speed.",
      state: "open", then: `With the ${eng} now: saving in batches of 500.`,
      later: { hours: 4, usd: 27, basis: "Left as it is, the backfill job is rewritten after the cutover date has already moved." },
    },
  ];
}

export function harborCatches(team: Role[]): Catch[] {
  const { arch, lead } = titles(team);
  return [
    {
      id: "hk1", time: "14:27", by: [arch], in: lead, stage: "plan",
      what: "The draft sent reminders from a timer inside the app server. With two servers running, every customer would have been reminded twice.",
      state: "fixed", then: "Changed before the milestone reached you: reminders go through the job queue.",
      later: { hours: 7, usd: 46, basis: "The sender, its tests and the log of what was sent would have been rebuilt around the queue." },
    },
  ];
}
