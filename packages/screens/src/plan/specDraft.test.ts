import { describe, expect, it } from "vitest";
import { featurePath, renderDraft, specDraft } from "./specDraft";

describe("visual specification drafts", () => {
  it("keeps front matter, custom sections and fenced headings when editing a requirement", () => {
    const source = "---\nstatus: draft\n---\n# Offline\n\n## Example\n\n```sh\n## inside a code fence\n```\n\n## Acceptance\n\nOld text\n";
    const draft = specDraft(source);
    expect(draft.sections.map(s => s.label)).toEqual(["Overview", "Example", "Acceptance"]);
    expect(renderDraft(draft, "Offline", { 2: "New text" })).toBe(source.replace("Old text", "New text"));
  });

  it("edits a section-only document without inserting an empty heading", () => {
    const draft = specDraft("## Tasks\n\nOriginal\n");
    expect(renderDraft(draft, "", { 1: "Updated" })).toBe("## Tasks\n\nUpdated\n");
  });

  it("round-trips punctuation typed into the title and generates a project-relative destination", () => {
    const title = "Read [offline] #1";
    expect(specDraft(renderDraft(specDraft(""), title, {})).title).toBe(title);
    expect(featurePath(title, ["specs/008-sync/spec.md"])).toBe("specs/009-read-offline-1/spec.md");
    expect(featurePath("آفلاین", [])).toBe("specs/001-آفلاین/spec.md");
  });
});
