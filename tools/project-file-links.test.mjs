import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import scan from "../apps/desktop/electron/scan.cjs";

it("resolves a cited range against same-named files and offers choices when both fit", async () => {
  const base = await mkdtemp(join(tmpdir(), "shiproom-links-"));
  try {
    const files = ["runtime", "fixture"].map(dir => join(base, dir, "guide.test.ts"));
    for (const dir of ["runtime", "fixture"]) await mkdir(join(base, dir));
    await writeFile(files[0], "first\nsecond\nthird\n");
    await writeFile(files[1], "only line\n");
    expect(await scan.findProjectFile(base, "guide.test.ts:2–3")).toEqual({ file: files[0] });
    expect(await scan.findProjectFile(base, "guide.test.ts:1")).toEqual({ ambiguous: true, files: files.sort() });
    expect((await scan.findProjectFile(base, "missing.ts:1")).file).toBeUndefined();
  } finally { await rm(base, { recursive: true, force: true }); }
});
