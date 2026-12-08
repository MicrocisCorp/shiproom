// What Shiproom can tell about a code folder before any agent runs: facts read from the file system and from
// git, never a judgement about the code (the Project Lead reads the code itself when it drafts the plan).
// Strictly read-only: nothing is created, changed or locked in the folder.
const fs = require("node:fs/promises");
const { constants: fsc } = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");

// Instruction files the provider CLIs already read on their own.
const AGENT_FILES = ["CLAUDE.md", "AGENTS.md", "GEMINI.md", ".cursorrules"];

// Manifest file → what it says the project is built with.
const MANIFESTS = {
  "package.json": null, // read for its dependencies below
  "tsconfig.json": "TypeScript",
  "pyproject.toml": "Python", "requirements.txt": "Python",
  "Cargo.toml": "Rust", "go.mod": "Go", "Package.swift": "Swift", "pubspec.yaml": "Flutter",
  "Gemfile": "Ruby", "pom.xml": "Java", "build.gradle": "Gradle", "build.gradle.kts": "Gradle",
  "composer.json": "PHP", "Dockerfile": "Docker",
};
// Dependencies worth naming, in the order they are shown.
const KNOWN_DEPS = [
  ["next", "Next.js"], ["expo", "Expo"], ["react-native", "React Native"], ["react", "React"], ["vue", "Vue"], ["svelte", "Svelte"],
  ["@angular/core", "Angular"], ["electron", "Electron"], ["vite", "Vite"], ["tailwindcss", "Tailwind"], ["express", "Express"],
  ["fastify", "Fastify"], ["@nestjs/core", "NestJS"], ["prisma", "Prisma"], ["vitest", "Vitest"], ["jest", "Jest"], ["@playwright/test", "Playwright"],
];

// git, read-only and inert. Opening a folder must never run a program the folder itself configures, so only
// commands that read refs, history and the index are used (never `status`, `diff` or `checkout`, which run the
// repository's clean/smudge filters), and what could still start a process is switched off: the fsmonitor
// hook, hooks, the lazy fetch of a partial clone, and every transport.
// Resolves { ok, out } when git answered (ok is false for a non-zero exit) and null when it gave no answer:
// not installed, timed out, or too much output. No answer is never turned into a fact.
function git(dir, args) {
  return new Promise((resolve) => {
    execFile("git", ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "protocol.allow=never", "-C", dir, ...args],
      { timeout: 4000, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1" } },
      (err, stdout) => {
        if (!err) return resolve({ ok: true, out: stdout });
        resolve(typeof err.code === "number" && !err.killed ? { ok: false, out: "" } : null);
      });
  });
}

// The repository this folder belongs to, found by looking for .git here and in each parent. Checked on disk
// first so git is only ever started for a folder that really is in a repository.
async function gitRoot(dir) {
  for (let at = dir; ; at = path.dirname(at)) {
    if (await fs.stat(path.join(at, ".git")).then(() => true, () => false)) return at;
    if (path.dirname(at) === at) return null;
  }
}

// Each fact is null when git did not answer for it; the setup screen leaves an unknown fact out.
async function gitFacts(dir) {
  const root = await gitRoot(dir);
  if (!root) return null;
  const [ref, head, count, files] = await Promise.all([
    git(dir, ["symbolic-ref", "--short", "-q", "HEAD"]), // the branch; exits 1 on a detached HEAD
    git(dir, ["rev-parse", "-q", "--verify", "HEAD^{commit}"]), // exits 1 while the branch has no commit yet
    git(dir, ["rev-list", "--count", "HEAD"]),
    git(dir, ["ls-files", "-z"]),
  ]);
  const branch = ref?.ok ? ref.out.trim() || null : null;
  const counted = count?.ok ? Number(count.out.trim()) : NaN;
  return {
    root,
    branch,
    detached: !!ref && !ref.ok && !!head?.ok,
    commits: Number.isSafeInteger(counted) ? counted : branch && head && !head.ok ? 0 : null,
    files: files?.ok ? files.out.split("\0").filter(Boolean).length : null,
  };
}

// package.json, read only when it is a regular file of a sane size. The folder is untrusted: a link, a pipe
// or a device under that name is never opened or followed.
const MAX_MANIFEST = 2 * 1024 * 1024;
async function readManifest(file) {
  let handle;
  try {
    handle = await fs.open(file, fsc.O_RDONLY | fsc.O_NOFOLLOW | fsc.O_NONBLOCK);
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_MANIFEST) return null;
    const { bytesRead, buffer } = await handle.read(Buffer.alloc(stat.size), 0, stat.size, 0);
    return JSON.parse(buffer.toString("utf8", 0, bytesRead));
  } catch { return null; } finally { await handle?.close().catch(() => {}); }
}

async function scanFolder(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const names = new Set(entries.map((e) => e.name));
  const visible = entries.filter((e) => !e.name.startsWith("."));
  const manifests = Object.keys(MANIFESTS).filter((f) => names.has(f));
  const stack = [];
  const add = (x) => { if (x && !stack.includes(x)) stack.push(x); };
  let name = path.basename(dir);
  if (entries.some((e) => e.name === "package.json" && e.isFile())) {
    const pkg = await readManifest(path.join(dir, "package.json"));
    const own = (o) => (o && typeof o === "object" && !Array.isArray(o) ? o : {});
    const deps = { ...own(own(pkg).dependencies), ...own(own(pkg).devDependencies) };
    for (const [dep, label] of KNOWN_DEPS) if (Object.hasOwn(deps, dep)) add(label);
    if (!stack.length) add("Node.js");
    if (Object.hasOwn(deps, "typescript")) add("TypeScript");
    if (typeof own(pkg).productName === "string" && pkg.productName.trim()) name = pkg.productName.trim().slice(0, 80);
  }
  for (const f of manifests) add(MANIFESTS[f]);
  if (entries.some((e) => e.name.endsWith(".xcodeproj") || e.name.endsWith(".xcworkspace"))) add("Xcode project");
  const ci = names.has(".github") && await fs.stat(path.join(dir, ".github", "workflows")).then((s) => s.isDirectory(), () => false);
  const home = os.homedir();
  return {
    path: dir,
    display: dir === home ? "~" : dir.startsWith(home + path.sep) ? "~" + dir.slice(home.length) : dir,
    name,
    empty: visible.length === 0,
    items: visible.length,
    git: await gitFacts(dir),
    stack,
    manifests,
    agentFiles: AGENT_FILES.filter((f) => names.has(f)),
    shiproom: names.has(".shiproom"),
    ci,
  };
}

// Agents sometimes cite a filename or omit the nested repository's first directory.
async function findProjectFile(base, citation) {
  const suffix = path.normalize(citation.replace(/:\d+(?::\d+|[–-]\d+)?$/, ""));
  if (!path.isAbsolute(base) || path.isAbsolute(citation) || citation.split(/[\\/]/).includes("..")) return {};
  const skip = new Set(["node_modules", "target", "dist", "__pycache__", "coverage"]);
  const pending = [base];
  const files = [];
  while (pending.length) {
    const dir = pending.pop();
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const candidate = path.join(dir, entry.name);
      if (entry.isDirectory() && !entry.name.startsWith(".") && !skip.has(entry.name)) pending.push(candidate);
      if (!entry.isFile() || !candidate.endsWith(path.sep + suffix)) continue;
      files.push(candidate);
    }
  }
  const line = citation.match(/:(\d+)(?:[–-](\d+)|:\d+)?$/);
  if (files.length > 1 && line) {
    const end = Number(line[2] ?? line[1]);
    const matches = [];
    for (const file of files) {
      try {
        const handle = await fs.open(file, "r");
        try {
          let count = 0;
          for await (const _ of handle.readLines()) {
            if (++count >= end) { matches.push(file); break; }
          }
        } finally { await handle.close(); }
      } catch { matches.push(file); } // An unreadable candidate cannot be ruled out.
    }
    if (matches.length === 1) return { file: matches[0] };
    if (matches.length) return { ambiguous: true, files: matches.sort() };
  }
  return files.length > 1 ? { ambiguous: true, files: files.sort() } : { file: files[0] };
}

module.exports = { scanFolder, findProjectFile };
