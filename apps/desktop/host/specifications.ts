import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, link, lstat, mkdir, open, readdir, realpath, rename, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import type { SpecificationFile } from "@shiproom/protocol";

const run = promisify(execFile);
const limit = 256 * 1024;
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const missing = (e: unknown) => (e as NodeJS.ErrnoException)?.code === "ENOENT";
const featurePath = /^specs\/[^./\\][^/\\]*\/(spec|plan|tasks|research|data-model|quickstart)\.md$/u;

function validPath(file: string) {
  if (typeof file !== "string" || !file.endsWith(".md") || file.length > 1024 ||
      /[\\:\x00-\x1f]/u.test(file) || file.split("/").some(part => !part || part.startsWith(".") || part === "..")) {
    if (file !== ".specify/memory/constitution.md" && !(typeof file === "string" && /^\.specify\/templates\/(spec|plan|tasks|checklist|constitution)-template\.md$/.test(file))) throw Error("Choose a Markdown document in this project.");
  }
}

async function location(folder: string, file: string) {
  validPath(file);
  const root = await realpath(folder);
  const target = join(root, file);
  const parent = await realpath(dirname(target));
  if (parent !== dirname(target)) throw Error("Use a project directory directly, without symbolic links.");
  return target;
}

async function readBytes(target: string) {
  const handle = await open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit || await realpath(target) !== target) throw Error("Choose a regular Markdown file of at most 256 KiB.");
    const bytes = Buffer.alloc(limit + 1);
    let count = 0;
    while (count < bytes.length) {
      const read = await handle.read(bytes, count, bytes.length - count, null);
      if (!read.bytesRead) break;
      count += read.bytesRead;
    }
    if (count > limit) throw Error("This document exceeds 256 KiB.");
    return { data: bytes.subarray(0, count), mode: stat.mode & 0o777 };
  } finally { await handle.close(); }
}

export async function readSpecification(folder: string, file: string): Promise<SpecificationFile> {
  const { data } = await readBytes(await location(folder, file));
  const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
  if (content.includes("\0")) throw Error("Choose a UTF-8 Markdown file.");
  const doc: SpecificationFile = { path: file, content, digest: hash(data) };
  const git = (...args: string[]) => run("git", ["--no-optional-locks", "--no-replace-objects", "-c", "protocol.allow=never", "-C", folder, ...args],
    { timeout: 4000, maxBuffer: limit + 1, encoding: "buffer", env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0" } });
  try {
    const commit = (await git("rev-parse", "--verify", "HEAD")).stdout.toString().trim();
    const blob = (await git("rev-parse", "--verify", commit + ":./" + file)).stdout.toString().trim();
    if (/^[a-f0-9]{40,64}$/.test(blob) && (await git("cat-file", "blob", blob)).stdout.equals(data)) Object.assign(doc, { commit, blob });
  } catch { /* The exact bytes and digest remain available for local documents. */ }
  return doc;
}

export async function discoverSpecifications(folder: string) {
  const dir = join(await realpath(folder), "specs");
  try {
    if (await realpath(dir) !== dir) return [];
    const entries = await readdir(dir, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
      const file = "specs/" + entry.name + "/spec.md";
      if (!entry.isDirectory() || !featurePath.test(file)) continue;
      try { if ((await lstat(join(dir, entry.name, "spec.md"))).isFile()) files.push(file); }
      catch (e) { if (!missing(e)) throw e; }
    }
    return files.sort();
  } catch (e) { if (missing(e)) return []; throw e; }
}

export async function featureDocuments(folder: string, file: string) {
  const spec = await readSpecification(folder, file);
  const docs = [spec];
  const companions = basename(file) === "spec.md" ? ["plan.md", "tasks.md", "research.md", "data-model.md", "quickstart.md"].map(n => file.slice(0, -7) + n) : [];
  if (basename(file) === "spec.md") {
    for (const name of ["checklists", "contracts"]) {
      const documentsDir = join(await realpath(folder), dirname(file), name);
      try {
        if (await realpath(documentsDir) !== documentsDir) throw Error("Feature document directories must be inside the project without symbolic links.");
        const entries = await readdir(documentsDir, { withFileTypes: true });
        const prefix = file.slice(0, -7) + name + "/";
        companions.push(...entries.filter(entry => entry.isFile() && !entry.name.startsWith(".") && entry.name.endsWith(".md")).map(entry => prefix + entry.name).sort());
      } catch (e) { if (!missing(e)) throw e; }
    }
  }
  let bytes = Buffer.byteLength(spec.content);
  for (const path of [...companions, ".specify/memory/constitution.md"]) {
    if (path === file) continue;
    try {
      const doc = await readSpecification(folder, path);
      bytes += Buffer.byteLength(doc.content);
      if (bytes > 1024 * 1024) throw Error("This feature exceeds the 1 MiB planning document limit.");
      if (docs.length === 64) throw Error("Select a smaller feature with at most 64 planning documents.");
      docs.push(doc);
    }
    catch (e) { if (!missing(e)) throw e; }
  }
  return docs;
}

export async function specificationTemplate(folder: string, kind: string) {
  if (!["spec", "plan", "tasks", "constitution", "checklist"].includes(kind)) throw Error("Unknown template.");
  try { return (await readSpecification(folder, `.specify/templates/${kind}-template.md`)).content; }
  catch (e) { if (missing(e)) return null; throw e; }
}

const saving = new Set<string>();

export async function saveSpecification(folder: string, file: string, expected: string | null, content: string) {
  if (typeof content !== "string" || !content.trim() || content.includes("\0") || Buffer.byteLength(content) > limit) throw Error("Enter a nonempty Markdown document of at most 256 KiB.");
  validPath(file);
  if (!featurePath.test(file) && file !== ".specify/memory/constitution.md") throw Error("Edit a feature document under specs or the project constitution.");
  const root = await realpath(folder);
  if (expected === null) {
    let current = root;
    for (const part of file.split("/").slice(0, -1)) {
      current = join(current, part);
      try { await mkdir(current); } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
      if (await realpath(current) !== current) throw Error("Choose a project directory without symbolic links.");
    }
  }
  const target = await location(root, file);
  if (saving.has(target)) throw Error("Another save is in progress. Try again.");
  saving.add(target);
  const temp = join(dirname(target), ".shiproom-" + randomUUID());
  try {
    const before = expected === null ? null : await readBytes(target);
    if (before) await access(target, constants.W_OK);
    if (before && hash(before.data) !== expected) throw Error("The file changed on disk. Reload it before saving.");
    const staged = await open(temp, "wx", before?.mode ?? 0o644);
    try { await staged.writeFile(content); await staged.sync(); } finally { await staged.close(); }
    if (expected === null) await link(temp, target);
    else {
      if (hash((await readBytes(target)).data) !== expected) throw Error("The file changed during the edit. Reload it before saving.");
      await rename(temp, target);
    }
    return await readSpecification(root, file);
  } finally { saving.delete(target); await unlink(temp).catch(e => { if (!missing(e)) throw e; }); }
}
