import { describe, expect, it } from "vitest";
import type { ChangedFile } from "@shiproom/protocol";
import { documentSource } from "./documentSource";

const file: ChangedFile = { path: "docs/plan.MD", add: 3, del: 0, notes: [], diff: [
  { kind: "hunk", s: "@@ -0,0 +1,3 @@" },
  ...["# Plan", "", "A paragraph"].map((s, i) => ({ n: i + 1, kind: "add" as const, s })),
] };

describe("the complete document view", () => {
  it("keeps the recorded text and blank lines", () => {
    expect(documentSource(file)).toBe("# Plan\n\nA paragraph");
  });
  it("keeps partial, deleted, truncated and non-document changes in the diff", () => {
    for (const changed of [{ path: "plan.ts" }, { del: 1 }, { diff: file.diff.slice(0, -1) },
      { diff: [{ kind: "hunk" as const, s: "@@ -1 +1,3 @@" }, ...file.diff.slice(1)] },
      { diff: [...file.diff.slice(0,-1), { kind: "hunk" as const, s: "… 1 more line not shown" }] }]) {
      expect(documentSource({ ...file, ...changed })).toBeNull();
    }
  });
});
