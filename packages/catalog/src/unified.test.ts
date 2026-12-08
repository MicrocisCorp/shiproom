import { describe, expect, it } from "vitest";
import { toUnified, type DiffLine } from "./unified";

const file = (diff: DiffLine[]) => ({ path: "src/audio/load.ts", diff });

describe("toUnified", () => {
  it("names the file on both sides", () => {
    expect(toUnified(file([{ kind: "ctx", s: "a" }]))).toMatch(/^--- a\/src\/audio\/load\.ts\n\+\+\+ b\/src\/audio\/load\.ts\n/);
  });
  it("counts each side of a hunk, so the header matches its body", () => {
    const out = toUnified(file([{ kind: "hunk", s: "@@ -41 +41 @@" }, { kind: "ctx", s: "one" }, { kind: "del", s: "two" }, { kind: "add", s: "2" }, { kind: "add", s: "3" }]));
    expect(out).toContain("@@ -41,2 +41,3 @@\n one\n-two\n+2\n+3\n");
  });
  it("starts each side where the first hunk says, and at line 1 when nothing says", () => {
    expect(toUnified(file([{ kind: "add", s: "x" }]))).toContain("@@ -1,0 +1,1 @@");
    expect(toUnified(file([{ kind: "hunk", s: "@@ -7,2 +9,2 @@" }, { kind: "add", s: "x" }]))).toContain("@@ -7,0 +9,1 @@");
  });
  it("opens a new hunk where the line numbers jump", () => {
    const out = toUnified(file([{ kind: "ctx", s: "a", n: 1 }, { kind: "ctx", s: "b", n: 20 }]));
    expect(out.match(/^@@ /gm)).toHaveLength(2);
    expect(out).toContain("@@ -20,1 +20,1 @@\n b");
  });
});
