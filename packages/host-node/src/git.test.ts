import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { nodeGit, sessionWorktrees } from "./git";

// Each test gets a repository of its own, committed as a test identity, with none of this machine's git settings.
const saved = { ...process.env };
let home = "", repo = "", trees = "";
beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), "shiproom-git-home-"));
  await writeFile(join(home, "gitconfig"), "");
  Object.assign(process.env, {
    GIT_CONFIG_GLOBAL: join(home, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Owner", GIT_AUTHOR_EMAIL: "owner@example.com", GIT_COMMITTER_NAME: "Owner", GIT_COMMITTER_EMAIL: "owner@example.com",
  });
});
afterAll(async () => { process.env = saved; await rm(home, { recursive: true, force: true }); });
beforeEach(async () => {
  repo = await mkdtemp(join(tmpdir(), "shiproom-repo-"));
  trees = await mkdtemp(join(tmpdir(), "shiproom-trees-"));
});
afterEach(async () => { await rm(repo, { recursive: true, force: true }); await rm(trees, { recursive: true, force: true }); });

const git = nodeGit();
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();

describe("git for the team", () => {
  it("starts a repository in an empty folder, and finds the top of one from inside it", async () => {
    expect(await git.root(repo)).toBeNull();
    await git.init(repo);
    expect(await git.root(repo)).toBe(await realpath(repo));
    expect(sh(repo, "log", "--format=%s %an")).toBe("Start of the project Owner");
    expect(await git.resolve(repo, "HEAD")).toMatch(/^[0-9a-f]{40}$/);
    expect(await git.resolve(repo, "refs/heads/nope")).toBeNull();
  });

  it("works a task on its own branch in a worktree outside the project, and never touches the owner's checkout", async () => {
    await git.init(repo);
    await writeFile(join(repo, "app.ts"), "export const a = 1;\n");
    sh(repo, "add", "-A"); sh(repo, "commit", "-qm", "First");
    const base = (await git.resolve(repo, "HEAD"))!;
    await git.branch(repo, "shiproom/notes/main", base);
    await git.branch(repo, "shiproom/notes/1.1-cache", base);
    const tree = join(trees, "p1", "1.1");
    await git.addWorktree(repo, tree, "shiproom/notes/1.1-cache");

    expect(await git.commitAll(tree, "Nothing")).toBeNull(); // nothing changed
    await writeFile(join(tree, "app.ts"), "export const a = 2;\nexport const b = 3;\n");
    await writeFile(join(tree, "new file.ts"), "x\n");
    const sha = (await git.commitAll(tree, "Cache lessons\n\nStore each lesson."))!;
    expect(sh(tree, "log", "-1", "--format=%s|%an|%b")).toBe("Cache lessons|Owner|Store each lesson.");

    expect(await git.mergeBase(repo, base, sha)).toBe(base);
    const files = await git.changes(repo, base, sha);
    expect(files.map((f) => [f.path, f.add, f.del])).toEqual([["app.ts", 2, 1], ["new file.ts", 1, 0]]);
    expect(files[0].diff).toEqual([
      { kind: "hunk", s: "@@ -1 +1,2 @@" },
      { kind: "del", s: "export const a = 1;" },
      { n: 1, kind: "add", s: "export const a = 2;" },
      { n: 2, kind: "add", s: "export const b = 3;" },
    ]);

    await expect(git.merge(repo, "shiproom/notes/main", "shiproom/notes/1.1-cache", "Wrong revision", base)).rejects.toThrow("changed after review");
    expect(sh(repo, "rev-parse", "shiproom/notes/main")).toBe(base);
    const merged = await git.merge(repo, "shiproom/notes/main", "shiproom/notes/1.1-cache", "Merge 1.1 Cache lessons");
    expect("sha" in merged && sh(repo, "log", "-1", "--format=%s %p", "shiproom/notes/main")).toBe(`Merge 1.1 Cache lessons ${base.slice(0, 7)} ${sha.slice(0, 7)}`);
    // The owner's own branch and folder are as they were.
    expect(sh(repo, "rev-parse", "HEAD")).toBe(base);
    expect(await readFile(join(repo, "app.ts"), "utf8")).toBe("export const a = 1;\n");
    expect(sh(repo, "status", "--porcelain")).toBe("");

    await git.removeWorktree(repo, tree);
    await expect(stat(tree)).rejects.toThrow();
    expect(await git.resolve(repo, "refs/heads/shiproom/notes/1.1-cache")).toBe(sha); // the branch stays
  });

  it("reports a conflict instead of merging it, and leaves it in the engineer's files to resolve", async () => {
    await git.init(repo);
    await writeFile(join(repo, "a.txt"), "one\n");
    sh(repo, "add", "-A"); sh(repo, "commit", "-qm", "First");
    const base = (await git.resolve(repo, "HEAD"))!;
    for (const b of ["shiproom/p/main", "shiproom/p/1.1", "shiproom/p/1.2"]) await git.branch(repo, b, base);
    const t1 = join(trees, "1.1"), t2 = join(trees, "1.2");
    await git.addWorktree(repo, t1, "shiproom/p/1.1");
    await git.addWorktree(repo, t2, "shiproom/p/1.2");
    await writeFile(join(t1, "a.txt"), "two\n"); await git.commitAll(t1, "Two");
    await writeFile(join(t2, "a.txt"), "three\n"); await git.commitAll(t2, "Three");
    expect(await git.merge(repo, "shiproom/p/main", "shiproom/p/1.1", "Merge 1.1")).toHaveProperty("sha");
    expect(await git.merge(repo, "shiproom/p/main", "shiproom/p/1.2", "Merge 1.2")).toEqual({ conflicts: ["a.txt"] });

    expect(await git.mergeInto(t2, "shiproom/p/main")).toEqual({ conflicts: ["a.txt"] });
    expect(await readFile(join(t2, "a.txt"), "utf8")).toContain("<<<<<<<");
    await writeFile(join(t2, "a.txt"), "two and three\n");
    const resolved = (await git.commitAll(t2, "Resolve 1.2 with 1.1"))!;
    expect(sh(t2, "log", "-1", "--format=%p", resolved).split(" ")).toHaveLength(2); // a merge commit
    expect(await git.merge(repo, "shiproom/p/main", "shiproom/p/1.2", "Merge 1.2")).toHaveProperty("sha");
  });

  it("will not move a branch that is checked out, and runs nothing the repository configures", async () => {
    await git.init(repo);
    const base = (await git.resolve(repo, "HEAD"))!;
    await git.branch(repo, "shiproom/p/1.1", base);
    await expect(git.merge(repo, "main", "shiproom/p/1.1", "Merge")).rejects.toThrow(/checked out/);
    // A hook that would leave a mark if it ran.
    sh(repo, "config", "core.hooksPath", ".hooks");
    await writeFile(join(repo, "hook.sh"), "");
    execFileSync("mkdir", ["-p", join(repo, ".hooks")]);
    await writeFile(join(repo, ".hooks", "pre-commit"), `#!/bin/sh\ntouch "${join(repo, "ran")}"\n`, { mode: 0o755 });
    await writeFile(join(repo, "b.txt"), "b\n");
    await git.commitAll(repo, "B");
    await expect(stat(join(repo, "ran"))).rejects.toThrow();
    await expect(git.branch(repo, "--force", base)).rejects.toThrow(/Not a branch name/);
  });
});

async function realpath(p: string) { const { realpath: rp } = await import("node:fs/promises"); return rp(p); }

it("isolates two task checkouts and preserves both versions after an integration conflict", async () => {
  await git.init(repo);
  await writeFile(join(repo, "notes"), "original\n");
  await git.commitAll(repo, "Base");
  const work = sessionWorktrees(trees);
  const [a, b] = await Promise.all([work.create(repo, "first"), work.create(repo, "second")]);
  if (!a || !b) throw Error("Expected both checkouts");
  expect(a.baseCommit).toBe(b.baseCommit);
  await writeFile(join(a.folder, "notes"), "first\n");
  await writeFile(join(b.folder, "notes"), "second\n");
  expect(await work.review(a.folder, a)).toMatchObject({ dirty: true, patch: expect.stringContaining("+first") });
  expect(await readFile(join(repo, "notes"), "utf8")).toBe("original\n");
  const shaA = (await git.commitAll(a.folder, "First task"))!;
  const shaB = (await git.commitAll(b.folder, "Second task"))!;
  await expect(work.integrate(repo, a.folder, a, a.baseCommit)).rejects.toThrow("changed");
  await work.integrate(repo, a.folder, a, shaA);
  await expect(work.integrate(repo, b.folder, b, shaB)).rejects.toThrow("conflicts in notes");
  expect(sh(repo, "status", "--porcelain")).toBe("");
  expect(await readFile(join(repo, "notes"), "utf8")).toBe("first\n");
  expect(await readFile(join(b.folder, "notes"), "utf8")).toBe("second\n");
});

it("creates and integrates a session in the selected nested repository", async () => {
  const child = await mkdtemp(join(repo, "nested-"));
  await git.init(child);
  const canceled = sessionWorktrees(trees, async () => null);
  expect(await canceled.create(repo, "task", true)).toBeNull();
  const work = sessionWorktrees(trees, async () => child);
  expect(await work.create(repo, "task")).toBeNull();
  const checkout = await work.create(repo, "task", true);
  if (!checkout) throw Error("Expected a session checkout");
  await writeFile(join(checkout.folder, "note"), "session change");
  const head = (await git.commitAll(checkout.folder, "Add note"))!;
  await work.integrate(repo, checkout.folder, checkout, head);
  expect(await readFile(join(child, "note"), "utf8")).toBe("session change");
  expect(await git.root(repo)).toBeNull();
});

it("reviews and integrates the revision assembled by the team", async () => {
  await git.init(repo);
  const work = sessionWorktrees(trees);
  const task = await work.create(repo, "task");
  if (!task) throw Error("Expected a coding session");
  const branch = "shiproom/task/main";
  const assembly = join(trees, "team");
  await git.branch(repo, branch, task.baseCommit);
  await git.addWorktree(repo, assembly, branch);
  await writeFile(join(assembly, "answer"), "assembled");
  const head = (await git.commitAll(assembly, "Team change"))!;
  expect(await work.review(task.folder, task, branch)).toMatchObject({ head, dirty: false, patch: expect.stringContaining("+assembled") });
  await work.integrate(repo, task.folder, task, head, branch);
  expect(await readFile(join(repo, "answer"), "utf8")).toBe("assembled");
});
