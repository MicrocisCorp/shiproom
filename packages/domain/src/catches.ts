// Catches: what one agent found in another's work before it cost anything. Every catch names who found it,
// whose work it was in and where (a plan, a change under review, or an update on its way to the owner), and
// carries the finder's estimate of what the same problem would have cost if it had been found later.
// The estimate arrives as data from the agent that made the catch, with its basis, the same way a trade-off
// model does. Shiproom adds them up; it never invents one, so a catch can have none.

export interface Estimate {
  hours: number; // agent working time to redo it after other work was built on it
  usd: number; // the tokens that rework would use, at the provider's list price
  basis: string; // what would have had to be redone, in one line
}

export interface Catch {
  id: string;
  seq?: number;
  time: string; // same forms as the Briefing: "14:02" today, or "Nov 25 · 15:40"
  at?: number; // when it was caught, in milliseconds, where the engine keeps real time
  by: string[]; // role titles of whoever caught it (two when both found the same cause)
  in: string; // role title of whose work it was in
  stage: "plan" | "review" | "update";
  task?: string; // "2.3"
  csId?: string; // the change it was found in, when it was a review
  check?: string;
  where?: string;
  what: string;
  state: "open" | "fixed";
  then: string; // what happened to it
  later?: Estimate;
  estimatedByLead?: boolean;
}

export interface Tally { count: number; estimated: number; hours: number; usd: number }
const none = (): Tally => ({ count: 0, estimated: 0, hours: 0, usd: 0 });
const plus = (t: Tally, c: Catch, share: number): Tally => ({
  count: t.count + 1,
  estimated: t.estimated + (c.later ? 1 : 0),
  hours: t.hours + (c.later?.hours ?? 0) * share,
  usd: t.usd + (c.later?.usd ?? 0) * share,
});

// The total, and each agent's part of it. A catch two agents made counts once for each of them, and its
// estimate is split between them, so the agents' hours and dollars add up to the total.
export function tally(catches: Catch[]) {
  const by = new Map<string, Tally>();
  let total = none();
  for (const c of catches) {
    total = plus(total, c, 1);
    for (const who of c.by) by.set(who, plus(by.get(who) ?? none(), c, 1 / c.by.length));
  }
  return { total, by: [...by.entries()].map(([who, t]) => ({ who, ...t })).sort((a, b) => b.usd - a.usd || b.count - a.count) };
}
