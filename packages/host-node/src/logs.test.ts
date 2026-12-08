import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fileLogs } from "./logs";

let folder = "";
beforeEach(async () => { folder = await mkdtemp(join(tmpdir(), "shiproom-logs-")); });
afterEach(async () => { await rm(folder, { recursive: true, force: true }); });

describe("logs kept as files", () => {
  it("keeps entries in the order they were added, one line each", async () => {
    const logs = fileLogs(join(folder, "not-made-yet"));
    expect(await logs.list()).toEqual([]);
    expect(await logs.read("project-p1")).toEqual({ entries: [], unreadable: 0 });
    // Not waited for one by one: each write still lands after the one before it.
    await Promise.all([logs.append("project-p1", [{ n: 1 }, { n: 2 }]), logs.append("project-p1", [{ n: 3 }]), logs.append("workspace", [{ open: "p1" }])]);
    expect((await logs.read("project-p1")).entries).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);
    expect((await logs.list()).sort()).toEqual(["project-p1", "workspace"]);
    expect(await readFile(join(folder, "not-made-yet", "project-p1.jsonl"), "utf8")).toBe('{"n":1}\n{"n":2}\n{"n":3}\n');
  });

  it("is readable by the owner only", async () => {
    const logs = fileLogs(folder);
    await logs.append("project-p1", [{ n: 1 }]);
    expect((await stat(join(folder, "project-p1.jsonl"))).mode & 0o777).toBe(0o600);
  });

  it("leaves out a line that was cut short and counts it", async () => {
    await writeFile(join(folder, "project-p1.jsonl"), '{"n":1}\n{"n":2}\n{"n":3');
    expect(await fileLogs(folder).read("project-p1")).toEqual({ entries: [{ n: 1 }, { n: 2 }], unreadable: 1 });
  });

  it("starts the next entry on a line of its own after a line cut short, so only the broken one is lost", async () => {
    await writeFile(join(folder, "project-p1.jsonl"), '{"n":1}\n{"n":2');
    const logs = fileLogs(folder);
    await logs.append("project-p1", [{ n: 3 }]);
    await logs.append("project-p1", [{ n: 4 }]);
    expect(await logs.read("project-p1")).toEqual({ entries: [{ n: 1 }, { n: 3 }, { n: 4 }], unreadable: 1 });
  });

  it("never reaches outside its folder", async () => {
    const logs = fileLogs(folder);
    for (const name of ["../escape", "a/b", "", ".hidden", "x".repeat(200)]) {
      expect(() => logs.append(name, [{}])).toThrow();
      await expect(logs.read(name)).rejects.toThrow();
    }
  });

  it("forgets a log, after what was still being written to it", async () => {
    const logs = fileLogs(folder);
    void logs.append("project-p1", [{ n: 1 }]);
    await logs.remove("project-p1");
    expect(await logs.list()).toEqual([]);
    await logs.remove("project-p1"); // one that is already gone
  });
});
