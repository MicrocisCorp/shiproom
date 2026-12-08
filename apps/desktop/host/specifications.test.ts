import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { discoverSpecifications, featureDocuments, readSpecification, saveSpecification } from "./specifications";
import { specificationRevision } from "@shiproom/protocol";

let folder: string;
const path = "specs/001-draft/spec.md";
const git = (...args: string[]) => execFileSync("git", ["-C", folder, "-c", "core.hooksPath=/dev/null", "-c", "user.email=test@example.invalid", "-c", "user.name=Test", ...args], { encoding: "utf8" }).trim();
beforeEach(async () => { folder = await mkdtemp(join(tmpdir(), "shiproom-spec-")); git("init", "-q"); });
afterEach(async () => { await rm(folder, { recursive: true, force: true }); });

it("discovers untracked features and matches exact committed bytes, including in linked worktrees", async () => {
  const text = "# Draft\r\n\r\nFR-001 Keep the transcript.\r\n";
  const first = await saveSpecification(folder, path, null, text);
  expect(first.commit).toBeUndefined();
  await saveSpecification(folder, "specs/002-stop/spec.md", null, "# Stop");
  expect(await discoverSpecifications(folder)).toEqual([path, "specs/002-stop/spec.md"]);
  git("add", "."); git("commit", "-qm", "Two features");
  const tree = join(folder, "linked");
  git("worktree", "add", "--detach", "-q", tree, "HEAD");
  const doc = await readSpecification(tree, path);
  expect(doc).toMatchObject({ content: text, digest: first.digest, commit: git("rev-parse", "HEAD"), blob: git("rev-parse", "HEAD:" + path) });
  await writeFile(join(folder, path), "Changed locally");
  expect((await readSpecification(folder, path)).commit).toBeUndefined();
  expect((await readSpecification(tree, path)).content).toBe(text);
});

it("rejects stale saves and duplicate creates, retaining the winner of concurrent edits", async () => {
  const doc = await saveSpecification(folder, path, null, "# Draft");
  const writes = await Promise.allSettled(["Edit A", "Edit B"].map(text => saveSpecification(folder, path, doc.digest, text)));
  expect(writes.filter(w => w.status === "fulfilled")).toHaveLength(1);
  const winner = await readFile(join(folder, path), "utf8");
  await expect(saveSpecification(folder, path, null, "Replace")).rejects.toThrow();
  await expect(saveSpecification(folder, path, doc.digest, "Stale")).rejects.toThrow("changed");
  expect(await readFile(join(folder, path), "utf8")).toBe(winner);
});

it("pins companion documents and includes changes to the constitution in the displayed revision", async () => {
  await saveSpecification(folder, path, null, "spec");
  await saveSpecification(folder, "specs/001-draft/tasks.md", null, "tasks");
  const constitution = await saveSpecification(folder, ".specify/memory/constitution.md", null, "A");
  const first = await featureDocuments(folder, path);
  expect(first.map(d => d.content)).toEqual(["spec", "tasks", "A"]);
  await saveSpecification(folder, constitution.path, constitution.digest, "B");
  expect(specificationRevision(await featureDocuments(folder, path))).not.toBe(specificationRevision(first));
});

it("rejects oversized and non-text files and paths outside the project", async () => {
  await mkdir(join(folder, "specs"), { recursive: true });
  await writeFile(join(folder, "large.md"), Buffer.alloc(300000));
  await writeFile(join(folder, "bad.md"), Buffer.from([0xff]));
  for (const name of ["large.md", "bad.md", "../elsewhere.md", ".git/secret.md", "/outside.md"]) await expect(readSpecification(folder, name)).rejects.toThrow();
  if (process.platform !== "win32") {
    await symlink(tmpdir(), join(folder, "specs", "linked"));
    await expect(saveSpecification(folder, "specs/linked/spec.md", null, "x")).rejects.toThrow();
  }
});

it("includes feature checklists and contracts and reads project authoring templates", async () => {
  const { specificationTemplate } = await import("./specifications");
  await saveSpecification(folder, path, null, "Feature");
  for (const dir of ["checklists", "contracts"]) {
    await mkdir(join(folder, "specs/001-draft", dir));
    await writeFile(join(folder, "specs/001-draft", dir, "example.md"), dir);
  }
  expect((await featureDocuments(folder, path)).map(d => d.content)).toEqual(["Feature", "checklists", "contracts"]);
  expect(await specificationTemplate(folder, "plan")).toBeNull();
  await mkdir(join(folder, ".specify/templates"), { recursive: true });
  await writeFile(join(folder, ".specify/templates/plan-template.md"), "Project-specific plan");
  expect(await specificationTemplate(folder, "plan")).toBe("Project-specific plan");
});

it("counts existing planning files at the 64-document limit", async () => {
  await saveSpecification(folder, path, null, "# Feature");
  const dir = join(folder, "specs/001-draft/checklists");
  await mkdir(dir);
  await Promise.all(Array.from({ length: 63 }, (_, i) => writeFile(join(dir, i + ".md"), "Check")));
  expect(await featureDocuments(folder, path)).toHaveLength(64);
  await writeFile(join(dir, "extra.md"), "Another check");
  await expect(featureDocuments(folder, path)).rejects.toThrow("64 planning documents");
});
