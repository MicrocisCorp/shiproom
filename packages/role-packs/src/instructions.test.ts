import { describe, expect, it } from "vitest";
import { instructionsFor, type SessionFacts } from "./instructions";
import { library } from "./library";

const lead = library.find((t) => t.kind === "orchestrator")!;
const ux = library.find((t) => t.id === "ux")!;
const facts: SessionFacts = { project: "Field Notes", repo: "~/Code/field-notes", fresh: false, permission: "read", teammates: ["Architect", "QA Specialist"], teamRunning: false };

describe("a member's standing instructions", () => {
  it("says who it is and how it works, from its role pack", () => {
    const text = instructionsFor(lead, facts);
    expect(text).toContain('You are the Project Lead of the project "Field Notes"');
    for (const rule of lead.rules) expect(text).toContain(`- ${rule}`);
    for (const check of lead.checks) expect(text).toContain(`- ${check}`);
  });

  it("puts the UI/UX specialist's dialog-focus checklist item into its instructions", () => {
    const focusCheck = ux.checks.find((c) => c.toLowerCase().includes("dialog"));
    expect(focusCheck).toBeDefined();
    expect(instructionsFor(ux, facts)).toContain(`- ${focusCheck}`);
  });

  it("says only what is true of the session: it reads, changes nothing, and nobody else is running", () => {
    const text = instructionsFor(lead, facts);
    expect(text).toContain("You cannot change a file or run a command");
    expect(text).toContain("the Architect and QA Specialist. None of them is running yet");
    expect(text).toContain("The owner knows it as ~/Code/field-notes");
    expect(text).not.toContain("You can read and change files");
  });

  it("tells a tool that reads by running commands to stay in the project and to run nothing of the project's", () => {
    const text = instructionsFor(lead, { ...facts, commands: true });
    expect(text).toContain("- Read only inside the project.");
    expect(text).toContain("with commands that only read");
    expect(text).toContain("Do not run the project's own code, scripts or tests");
    expect(text).not.toContain("You cannot read outside the project");
    expect(text).not.toContain("or run a command");
  });

  it("does not speak of a team that is not there, or of limits that do not apply", () => {
    const alone = instructionsFor(lead, { ...facts, teammates: [] });
    expect(alone).not.toContain("None of them is running");
    expect(alone).toContain("You are the only agent on this project.");
    expect(alone).toContain("the change itself is not being made yet");
    const running = instructionsFor(lead, { ...facts, teamRunning: true });
    expect(running).not.toContain("None of them is running");
    expect(running).not.toContain("the only agent");
  });

  it("says what each permission level lets it do, and that it waits for the owner where its tool asks", () => {
    const ask = instructionsFor(lead, { ...facts, permission: "ask", commands: true });
    expect(ask).toContain("You can read and change files in the project and run commands.");
    expect(ask).toContain("put to the owner first: wait for the answer");
    expect(ask).toContain("name each one, and say which commands you ran");
    expect(ask).toContain("wait for the owner's go-ahead before you change files");
    expect(ask).not.toContain("You cannot change a file");
    expect(ask).not.toContain("not being made yet");
    expect(ask).not.toContain("Read only inside the project");
    expect(ask).toContain("ask to run it with wider access"); // a sandboxed tool asks rather than reporting a blocked result
    expect(instructionsFor(lead, { ...facts, permission: "ask" })).not.toContain("sandbox");
    expect(instructionsFor(lead, { ...facts, permission: "full", commands: true })).not.toContain("sandbox");
    expect(instructionsFor(lead, { ...facts, permission: "auto" })).toContain("Your tool approves what it judges safe");
    const full = instructionsFor(lead, { ...facts, permission: "full" });
    expect(full).toContain("You have full access");
    expect(full).toContain("say so before you touch anything outside it");
    expect(full).not.toContain("put to the owner");
  });
});
