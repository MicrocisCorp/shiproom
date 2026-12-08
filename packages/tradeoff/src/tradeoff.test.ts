import { describe, expect, it } from "vitest";
import { crossover, defaults, dependsOnSweep, evaluate, sweep, type TradeoffSpec } from "./index";

// A model the way an agent sends one: assumptions the owner can move, two options, a formula for each.
const spec: TradeoffSpec = {
  author: "Architect", basis: "list prices", baseline: "hosted",
  inputs: [
    { id: "users", label: "Users", value: 100, min: 10, max: 1000, step: 10, format: "int", sweep: true },
    { id: "price", label: "Price per user", value: 2, min: 1, max: 5, step: 1, format: "money" },
  ],
  metrics: [
    { id: "cost", label: "Cost a month", perspective: "Cost", format: "money", better: "lower", formula: { hosted: "users * price", own: "400 + users * 0.5" } },
    { id: "perUser", label: "Cost per user", perspective: "Cost", format: "money-fine", better: "lower", formula: { "*": "cost / users" } },
    { id: "setup", label: "Days to set up", perspective: "Time", format: "days", better: "lower", formula: { hosted: "1", own: "5" } },
  ],
};

describe("evaluate", () => {
  it("works out every metric for an option from the assumptions", () => {
    expect(evaluate(spec, "hosted", defaults(spec))).toEqual({ cost: 200, perUser: 2, setup: 1 });
    expect(evaluate(spec, "own", defaults(spec))).toEqual({ cost: 450, perUser: 4.5, setup: 5 });
  });

  it("lets a later metric use an earlier one, and one formula serve every option", () => {
    expect(evaluate(spec, "own", { users: 800, price: 2 }).perUser).toBe(1);
  });

  it("follows the owner's changed assumption", () => {
    expect(evaluate(spec, "hosted", { users: 100, price: 5 }).cost).toBe(500);
  });

  it("gives no number, and does not throw, for a formula it cannot work out", () => {
    const broken: TradeoffSpec = { ...spec, metrics: [{ ...spec.metrics[0], formula: { hosted: "users *" } }] };
    expect(evaluate(broken, "hosted", defaults(spec)).cost).toBeNaN();
  });
});

// Nothing an agent sends runs as code: a formula is arithmetic and can reach nothing else.
describe("a formula cannot reach outside the expression", () => {
  const attempt = (formula: string) => evaluate({ ...spec, metrics: [{ ...spec.metrics[0], formula: { hosted: formula } }] }, "hosted", defaults(spec)).cost;

  it.each([
    ['import({ evil: 1 }, {})'],
    ['evaluate("1 + 1")'],
    ['parse("1 + 1")'],
    ['compile("1 + 1")'],
    ['createUnit("knot", "0.5 m/s")'],
    ['simplify("x + x")'],
    ['derivative("x^2", "x")'],
  ])("%s gives no number", (formula) => {
    expect(attempt(formula)).toBeNaN();
  });

  it("has no access to the host's globals", () => {
    expect(attempt("process.exit(1)")).toBeNaN();
    expect(attempt('globalThis.constructor.constructor("return 1")()')).toBeNaN();
  });
});

describe("the chart's data", () => {
  it("sweeps the marked assumption across its range for each option", () => {
    const points = sweep(spec, defaults(spec), "cost", ["hosted", "own"], 3);
    expect(points.map((p) => p.x)).toEqual([10, 505, 1000]);
    expect(points[0]).toMatchObject({ hosted: 20, own: 405 });
  });

  it("finds where one option overtakes the other", () => {
    const x = crossover(sweep(spec, defaults(spec), "cost", ["hosted", "own"]), "hosted", "own");
    expect(x).toBeCloseTo(400 / 1.5, 0); // users * 2 = 400 + users * 0.5
  });

  it("knows which metrics move with the sweep and which are flat", () => {
    expect(dependsOnSweep(spec, defaults(spec), "cost", ["hosted", "own"])).toBe(true);
    expect(dependsOnSweep(spec, defaults(spec), "setup", ["hosted", "own"])).toBe(false);
  });
});
