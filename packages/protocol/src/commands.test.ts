import { describe, expect, it } from "vitest";
import { isCommand } from "./commands";

describe("isCommand", () => {
  it("accepts a known command that names its project", () => {
    expect(isCommand({ type: "say", project: "p1", text: "Add offline mode" })).toBe(true);
    expect(isCommand({ type: "look-away" })).toBe(true);
    expect(isCommand({ type: "autonomy", what: "Change architecture", rule: "ask" })).toBe(true);
  });

  it("turns away anything that is not a command", () => {
    for (const x of [null, undefined, "say", 3, [], {}, { type: 7 }, { type: "format-disk" }, { type: "toString" }, { type: "__proto__" }])
      expect(isCommand(x)).toBe(false);
  });

  it("turns away a project command that does not say which project", () => {
    expect(isCommand({ type: "say", text: "hello" })).toBe(false);
    expect(isCommand({ type: "decide", project: "", id: "d1", option: "a" })).toBe(false);
    expect(isCommand({ type: "approve-plan", project: 4 })).toBe(false);
  });

  it("turns away a command with a field missing or of the wrong kind", () => {
    const agent = { id: "eng", name: "", title: "Engineer", kind: "implementor", group: "Build", summary: "", focus: "", provider: "claude", model: "opus-5.5", authority: "worktree", trigger: "", rules: [], checks: [] };
    expect(isCommand({ type: "create-mission", id: "p1", name: "Notes", repo: "~/notes", folder: "/Users/me/notes", fresh: true, team: [agent] })).toBe(true);
    expect(isCommand({ type: "create-mission", id: "p1", name: "Notes", repo: "~/notes", folder: "/Users/me/notes", fresh: true })).toBe(false);
    expect(isCommand({ type: "create-mission", id: "p1", name: "Notes", repo: "~/notes", folder: "/Users/me/notes", fresh: true, team: [{ ...agent, rules: "none" }] })).toBe(false);
    expect(isCommand({ type: "add-role", project: "p1" })).toBe(false);
    expect(isCommand({ type: "upsert-template", template: { ...agent, kind: "root" } })).toBe(false);

    expect(isCommand({ type: "set-milestones", project: "p1", milestones: [{ id: "m1", title: "One", due: "Dec 4", state: "todo", tasks: [] }] })).toBe(true);
    expect(isCommand({ type: "set-milestones", project: "p1" })).toBe(false);
    expect(isCommand({ type: "set-milestones", project: "p1", milestones: [{ id: "m1", title: "One", due: "Dec 4", state: "todo" }] })).toBe(false);

    expect(isCommand({ type: "look", project: "p1", view: "plan" })).toBe(true);
    expect(isCommand({ type: "look", project: "p1", view: "everything" })).toBe(false);
    expect(isCommand({ type: "note-act", project: "p1", csId: "c1", path: "a.ts", line: "4", role: "Architect", act: "apply" })).toBe(false);
    expect(isCommand({ type: "autonomy", what: "Change architecture", rule: "always" })).toBe(false);
    expect(isCommand({ type: "say", project: "p1", text: "hello", attachments: [{ name: "a.png" }] })).toBe(false);
  });
});
