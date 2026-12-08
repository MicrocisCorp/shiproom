import { describe, expect, it } from "vitest";
import { readCall, TOOLS } from "./tools";

const proposal = {
  ownerChoice: "within-request",
  shape: "milestone", title: "Offline reading", summary: "Lessons open without a network.",
  milestones: [{ title: "Offline", tasks: [{ title: "Cache lessons", requirements: ["A saved lesson reopens offline."], minutes: 20, detail: "Store each lesson after its first open." }, { title: "Show offline state", requirements: ["The banner appears offline."], minutes: 10, detail: "A banner when offline.", engineer: "Full-Stack Engineer" }] }],
};

describe("the tools agents answer through", () => {
  it("takes a call that fits, with the space around its text taken off", () => {
    const read = readCall("propose_work", { ...proposal, title: "  Offline reading  " });
    expect(read).toEqual({ call: { name: "propose_work", input: { ...proposal, title: "Offline reading" } } });
  });

  it("says exactly what is wrong, so the agent can correct it", () => {
    expect(readCall("propose_work", { ...proposal, shape: "epic" })).toEqual({ wrong: "input.shape must be one of: ticket, milestone, plan." });
    expect(readCall("propose_work", { ...proposal, milestones: [{ title: "Offline", tasks: [{ ...proposal.milestones[0].tasks[0], minutes: "three" }] }] })).toEqual({ wrong: "input.milestones[0].tasks[0].minutes must be a number." });
    expect(readCall("propose_work", { ...proposal, milestones: [] })).toEqual({ wrong: "input.milestones needs at least 1 item." });
    expect(readCall("propose_work", { ...proposal, milestones: [{ title: "x", tasks: [{ title: "", detail: "d", minutes: 1 }] }] })).toEqual({ wrong: "input.milestones[0].tasks[0].title must not be empty." });
    expect(readCall("propose_work", { ...proposal, colour: "red" })).toEqual({ wrong: "input.colour is not a field of this tool." });
    expect(readCall("propose_work", null)).toEqual({ wrong: "input.shape is missing." });
    expect(readCall("delete_everything", {})).toEqual({ wrong: "There is no tool called delete_everything." });
  });

  it("holds the rules across fields that a schema cannot say", () => {
    expect(readCall("propose_work", { ...proposal, shape: "ticket" })).toEqual({ wrong: "A ticket is one milestone with one task. Use shape milestone for more tasks." });
    expect(readCall("propose_work", { ...proposal, milestones: [{ title: "Offline", tasks: [{ title: "Cache", detail: "Store lessons.", minutes: 5 }] }] })).toHaveProperty("wrong");
    expect(readCall("report_review", { task: "1.1", checks: [{ check: "Tests cover the change", met: false }] })).toEqual({ wrong: "input.checks[0].why is missing." });
    expect(readCall("propose_work", { ...proposal, milestones: [{ title: "Offline", tasks: [{ title: "Cache", detail: "Store lessons.", minutes: 5 }] }] })).toHaveProperty("wrong");
    expect(readCall("report_review", { task: "1.1", checks: [{ check: "Tests cover the change", met: true }] })).toEqual({ wrong: "input.checks[0].why is missing." });
    expect(readCall("report_review", { task: "1.1", checks: [{ check: "A", met: true, why: "Looked at A" }, { check: "A", met: true, why: "Looked at A" }] })).toEqual({ wrong: '"A" is reported twice.' });
    expect(readCall("settle_list", { task: "1.1", items: [{ text: "Keep 16 ms", from: ["QA"], checks: ["A"], how: "settled" }] })).toEqual({ wrong: 'Say how you settled "Keep 16 ms" in its ruling.' });
    const decision = { kind: "scope", title: "Sync", question: "Which?", context: "c", options: [{ id: "a", label: "A", detail: "d", tradeoff: "t" }, { id: "b", label: "B", detail: "d", tradeoff: "t" }], recommended: "c" };
    expect(readCall("propose_work", { ...proposal, ownerChoice: "resolved" })).toHaveProperty("wrong");
    expect(readCall("raise_decision", { ...decision, recommended: "a" })).toHaveProperty("wrong");
    const figure = { metric: "Build time", value: 3, unit: "minutes per build", kind: "measured", basis: "Timed three clean builds." };
    const measured = { ...decision, recommended: "a", options: decision.options.map(o => ({ ...o, figures: [figure] })) };
    expect(readCall("raise_decision", measured)).toMatchObject({ call: { input: measured } });
    expect(readCall("raise_decision", { ...measured, options: measured.options.map(o => ({ ...o, figures: [{ ...figure, basis: "" }] })) })).toHaveProperty("wrong");
    expect(readCall("raise_decision", decision)).toEqual({ wrong: "recommended must be one of the option ids: a, b." });
    expect(readCall("submit_for_review", { message: "x".repeat(101), summary: "s" })).toEqual({ wrong: "The first line of the commit message must be at most 100 characters." });
  });

  it("requires a time and token-cost estimate with a basis for each failed check", () => {
    const check = { check: "Review item", met: false, why: "Observed a mismatch." };
    const report = (item: object) => readCall("report_review", { task: "1.1", checks: [item] });
    expect(report(check)).toHaveProperty("wrong");
    expect(report({ ...check, later: { hours: 0.1, usd: 0.25, basis: "" } })).toHaveProperty("wrong");
    expect(report({ ...check, later: { hours: 0.1, usd: 0.25, basis: "One edit and a focused regression test." } })).toHaveProperty("call");
    expect(report({ ...check, met: true })).toHaveProperty("call");
  });

  it("describes each tool to the agent with the schema it is checked against", () => {
    for (const tool of Object.values(TOOLS)) {
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.description.length).toBeGreaterThan(40);
      expect(JSON.parse(JSON.stringify(tool.inputSchema))).toEqual(tool.inputSchema); // plain JSON, as MCP sends it
    }
  });
});
