import { describe, expect, it } from "vitest";
import { tally, type Catch } from "./index";

const caught = (by: string[], later?: { hours: number; usd: number }): Catch => ({
  id: by.join("+") + (later?.usd ?? ""), time: "14:02", by, in: "Full-Stack Engineer", stage: "review",
  what: "A problem.", state: "fixed", then: "Fixed.", later: later && { ...later, basis: "What would have been redone." },
});

describe("tally", () => {
  it("is empty when nothing has been caught", () => {
    expect(tally([])).toEqual({ total: { count: 0, estimated: 0, hours: 0, usd: 0 }, by: [] });
  });

  it("adds up the agents' own estimates and never invents one", () => {
    const { total } = tally([caught(["Architect"], { hours: 6, usd: 38 }), caught(["QA Specialist"], { hours: 5, usd: 31 }), caught(["Architect"])]);
    expect(total).toEqual({ count: 3, estimated: 2, hours: 11, usd: 69 });
  });

  it("credits a shared catch to both agents and splits its estimate, so the parts add up to the total", () => {
    const { total, by } = tally([caught(["Architect", "QA Specialist"], { hours: 4, usd: 26 }), caught(["Architect"], { hours: 6, usd: 38 })]);
    expect(by).toEqual([
      { who: "Architect", count: 2, estimated: 2, hours: 8, usd: 51 },
      { who: "QA Specialist", count: 1, estimated: 1, hours: 2, usd: 13 },
    ]);
    expect(by.reduce((n, a) => n + a.usd, 0)).toBe(total.usd);
    expect(by.reduce((n, a) => n + a.hours, 0)).toBe(total.hours);
    expect(total.count).toBe(2);
  });

  it("lists the agent whose catches were worth most first", () => {
    const { by } = tally([caught(["UI/UX Specialist"], { hours: 1, usd: 5 }), caught(["QA Specialist"], { hours: 9, usd: 64 })]);
    expect(by.map((a) => a.who)).toEqual(["QA Specialist", "UI/UX Specialist"]);
  });
});
