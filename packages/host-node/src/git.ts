// The owner's repositories, through the git they installed (record 0008). The team works on branches of its
// own, in worktrees outside the project, so nothing here checks anything out in the owner's folder. Nothing the
// repository configures to run is run: hooks and the fsmonitor are off, every transport is off, and a diff
// never starts an external diff or text conversion program. A commit carries the owner's own git identity.
import { execFile } from "node:child_process";
import { mkdir, realpath, rm } from "node:fs/promises";
import type { CheckoutRefs, SessionWorktrees } from "@shiproom/host-port";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import type { DiffLine, FileDiff, Git } from "@shiproom/host-port";

const INERT = ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "protocol.allow=never", "-c", "advice.detachedHead=false", "-c", "color.ui=false"];
const FILE_LINES = 1500; // the most of one file's diff that is kept
const ALL_LINES = 12_000; // the most of a whole change's diff that is kept
const SHA = /^[0-9a-f]{40,64}$/;
const BRANCH = /^(?!-)(?!.*\.\.)(?!.*[\s~^:?*[\\@{]).{1,200}$/; // a name git takes as a branch, never an option

class GitError extends Error {}

/** Runs git and returns what it printed. Rejects with git's own words when it exits with anything but `ok` codes. */
function run(cwd: string, args: string[], { ok = [0], timeoutMs = 60_000, env = {} }: { ok?: number[]; timeoutMs?: number; env?: Record<string, string> } = {}): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    execFile("git", [...INERT, "-C", cwd, ...args], {
      timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1", LC_ALL: "C", ...env },
    }, (error, stdout, stderr) => {
      const code = !error ? 0 : typeof error.code === "number" ? error.code : -1;
      if (ok.includes(code)) return resolve({ code, out: String(stdout) });
      const said = String(stderr).trim().split("\n").filter(Boolean).slice(-3).join(" ") || (error?.killed ? "git took too long." : error?.message ?? "git failed.");
      reject(new GitError(said));
    });
  });
}

const branchName = (name: string) => { if (!BRANCH.test(name)) throw new GitError(`Not a branch name: ${name}`); return name; };
const commitId = (sha: string) => { if (!SHA.test(sha)) throw new GitError(`Not a commit: ${sha}`); return sha; };

/** Reads `git diff --numstat -z`: added and deleted line counts ("-" for binary files) and each file's path. */
function numstat(out: string): { add: number; del: number; path: string }[] {
  const parts = out.split("\0");
  const files: { add: number; del: number; path: string }[] = [];
  for (let i = 0; i < parts.length; i++) {
    const head = parts[i];
    if (!head) continue;
    const [add, del, path] = head.split("\t");
    const count = (x: string) => (x === "-" ? 0 : Number(x) || 0);
    // A rename has an empty path here, then the old path and the new one.
    if (path === "") { files.push({ add: count(add), del: count(del), path: parts[i + 2] ?? "" }); i += 2; }
    else files.push({ add: count(add), del: count(del), path });
  }
  return files;
}

/** Reads one file's section of a unified diff into lines, numbered in the new file. */
function lines(section: string): DiffLine[] {
  const out: DiffLine[] = [];
  let n = 0;
  let body = false;
  for (const s of section.split("\n")) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(s);
    if (hunk) { n = Number(hunk[1]); body = true; out.push({ kind: "hunk", s }); continue; }
    if (!body) continue; // the header: paths, modes, index
    if (s.startsWith("+")) out.push({ n: n++, kind: "add", s: s.slice(1) });
    else if (s.startsWith("-")) out.push({ kind: "del", s: s.slice(1) });
    else if (s.startsWith(" ")) out.push({ n: n++, kind: "ctx", s: s.slice(1) });
    // "\ No newline at end of file" and the blank line git ends with say nothing more
  }
  return out;
}

async function resolve(repo: string, ref: string): Promise<string | null> {
  const r = await run(repo, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`], { ok: [0, 1, 128] });
  const sha = r.out.trim();
  return r.code === 0 && SHA.test(sha) ? sha : null;
}

export function nodeGit(): Git {
  return {
    resolve,
    async root(folder) {
      const r = await run(folder, ["rev-parse", "--show-toplevel"], { ok: [0, 128] }).catch(() => null);
      return r && r.code === 0 ? r.out.trim() || null : null;
    },

    async init(folder) {
      await run(folder, ["init", "--quiet", "--initial-branch=main"]);
      await run(folder, ["commit", "--quiet", "--allow-empty", "--no-verify", "-m", "Start of the project"]);
    },

    async branch(repo, name, at) {
      await run(repo, ["branch", "--no-track", "--end-of-options", branchName(name), commitId(at)]);
    },

    async addWorktree(repo, path, branch) {
      await mkdir(dirname(path), { recursive: true });
      await run(repo, ["worktree", "add", "--quiet", ...(SHA.test(branch) ? ["--detach"] : []), "--end-of-options", path, branchName(branch)], { timeoutMs: 300_000 });
    },

    async removeWorktree(repo, path) {
      await run(repo, ["worktree", "remove", "--force", "--force", "--end-of-options", path], { ok: [0, 128] });
      await rm(path, { recursive: true, force: true }); // what git left (it would not remove a folder it no longer knew)
      await run(repo, ["worktree", "prune"], { ok: [0, 128] });
    },

    async commitAll(worktree, message) {
      await run(worktree, ["add", "--all"], { timeoutMs: 300_000 });
      const merging = (await run(worktree, ["rev-parse", "--verify", "--quiet", "MERGE_HEAD"], { ok: [0, 1] })).code === 0;
      const staged = (await run(worktree, ["diff", "--cached", "--quiet", "--no-ext-diff"], { ok: [0, 1] })).code === 1;
      if (!staged && !merging) return null;
      await run(worktree, ["commit", "--quiet", "--no-verify", "--cleanup=strip", "-m", message], { timeoutMs: 120_000 });
      return (await run(worktree, ["rev-parse", "HEAD"])).out.trim();
    },

    async mergeBase(repo, a, b) {
      const r = await run(repo, ["merge-base", "--end-of-options", commitId(a), commitId(b)], { ok: [0, 1] });
      const sha = r.out.trim();
      return r.code === 0 && SHA.test(sha) ? sha : null;
    },

    async changedPaths(repo, from, to) {
      const result = await run(repo, ["diff", "--name-only", "--no-renames", "-z", commitId(from), commitId(to), "--"]);
      return result.out.split("\0").filter(Boolean);
    },

    async changes(repo, from, to) {
      const range = [commitId(from), commitId(to)];
      const flags = ["diff", "--no-color", "--no-ext-diff", "--no-textconv", "--find-renames"];
      const [stat, patch] = await Promise.all([run(repo, [...flags, "--numstat", "-z", ...range]), run(repo, [...flags, "--unified=3", ...range])]);
      const files = numstat(stat.out);
      const sections = patch.out.split(/^diff --git /m).slice(1);
      let left = ALL_LINES;
      return files.map((f, i): FileDiff => {
        const all = lines(sections[i] ?? "");
        const keep = Math.max(0, Math.min(FILE_LINES, left));
        left -= Math.min(all.length, keep);
        return all.length > keep ? { ...f, diff: all.slice(0, keep), cut: all.length - keep } : { ...f, diff: all };
      });
    },

    async merge(repo, into, from, message, expectedHead) {
      branchName(into); branchName(from);
      const list = (await run(repo, ["worktree", "list", "--porcelain"])).out;
      if (list.split("\n").includes(`branch refs/heads/${into}`)) throw new GitError(`${into} is checked out in a folder, so it cannot be moved. Switch that folder to another branch.`);
      const ours = await resolve(repo, `refs/heads/${into}`), theirs = await resolve(repo, `refs/heads/${from}`);
      if (!ours || !theirs) throw new GitError(`${ours ? from : into} does not exist.`);
      if (expectedHead && theirs !== expectedHead) throw new GitError("The task branch changed after review. Restore the reviewed revision or submit the new revision for review.");
      const merged = await run(repo, ["merge-tree", "--write-tree", "--name-only", "--no-messages", ours, theirs], { ok: [0, 1] });
      const [tree, ...rest] = merged.out.split("\n");
      if (merged.code === 1) return { conflicts: [...new Set(rest.map((x) => x.trim()).filter(Boolean))] };
      const sha = (await run(repo, ["commit-tree", commitId(tree.trim()), "-p", ours, "-p", theirs, "-m", message])).out.trim();
      await run(repo, ["update-ref", "-m", `Shiproom: ${message.split("\n")[0]}`, `refs/heads/${into}`, commitId(sha), ours]); // only if nobody moved it meanwhile
      return { sha };
    },

    async mergeInto(worktree, from) {
      const r = await run(worktree, ["merge", "--no-ff", "--no-commit", "--end-of-options", branchName(from)], { ok: [0, 1], timeoutMs: 120_000 });
      if (r.code === 0) return { conflicts: [] };
      const u = await run(worktree, ["diff", "--name-only", "--diff-filter=U", "--no-ext-diff"]);
      return { conflicts: u.out.split("\n").map((x) => x.trim()).filter(Boolean) };
    },
  };
}

// Each new task starts at a committed revision of the owner's selected repository.
async function childRepository(project: string, candidate: string) {
  const base = await realpath(project);
  const repo = await realpath(candidate);
  const path = relative(base, repo);
  if (!path || path === ".." || path.startsWith(".." + sep) || isAbsolute(path))
    throw new Error("Choose a repository inside the project folder.");
  return { path, repo };
}

export function sessionWorktrees(storage: string, choose?: (folder: string) => Promise<string | null>): SessionWorktrees {
  const currentBranch = async (folder: string) => (await run(folder, ["symbolic-ref", "--quiet", "--short", "HEAD"])).out.trim();
  const status = async (folder: string) => (await run(folder, ["status", "--porcelain=v1", "--untracked-files=normal"])).out;
  async function sessionHead(folder: string, checkout: CheckoutRefs, teamBranch?: string) {
    if (await currentBranch(folder) !== checkout.branch) throw new Error("Restore the session branch before reviewing it.");
    const head = await resolve(folder, "HEAD");
    if (!head) throw new Error("The session checkout has no commit.");
    if (!teamBranch) return head;
    const assembled = await resolve(folder, "refs/heads/" + branchName(teamBranch));
    if (!assembled) throw new Error("The team's assembled branch is missing.");
    const common = await nodeGit().mergeBase(folder, head, assembled);
    if (common === assembled) return head;
    if (common === head) return assembled;
    throw new Error("Merge the team's assembled branch into the session checkout, then review again.");
  }
  return {
    async create(repo: string, id: string, interactive = false) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,80}$/.test(id)) throw new Error("Invalid session ID.");
      const prefix = await run(repo, ["rev-parse", "--show-prefix"], { ok: [0, 128] });
      if (!interactive && (prefix.code || prefix.out.trim())) return null;
      let repository: string | undefined;
      if ((prefix.code || prefix.out.trim()) && choose) {
        const picked = await choose(repo);
        if (!picked) return null;
        const child = await childRepository(repo, picked);
        repo = child.repo;
        repository = child.path;
        if ((await run(repo, ["rev-parse", "--show-prefix"])).out.trim()) throw new Error("Choose the root of a Git repository.");
      } else if (prefix.code) throw new Error("Start a Git repository and make a first commit to create an isolated session.");
      else if (prefix.out.trim()) throw new Error("Open the repository root to create an isolated session.");
      const baseBranch = await currentBranch(repo).catch(() => "");
      if (!baseBranch && !interactive) return null;
      if (!baseBranch) throw new Error("Check out a named Git branch to enable coding.");
      const baseCommit = await resolve(repo, "refs/heads/" + baseBranch);
      if (!baseCommit && !interactive) return null;
      if (!baseCommit) throw new Error("Make a first Git commit before starting another session.");
      const branch = "shiproom/session-" + id;
      const folder = join(storage, id);
      await mkdir(storage, { recursive: true });
      await run(repo, ["worktree", "add", "-b", branch, folder, baseCommit]);
      return { branch, baseBranch, baseCommit, folder, repository };
    },
    async review(folder: string, checkout: CheckoutRefs, teamBranch?: string) {
      const head = await sessionHead(folder, checkout, teamBranch);
      const files = await status(folder);
      const patch = (await run(folder, ["diff", "--no-ext-diff", "--no-textconv", commitId(checkout.baseCommit), ...(files ? [] : [head]), "--"])).out;
      const preview = [files.trimEnd(), patch].filter(Boolean).join("\n\n");
      return { head, dirty: !!files, patch: preview.length > 100000 ? preview.slice(0, 100000) + "\n… Diff truncated. Review the full diff in the checkout." : preview };
    },
    async integrate(repo: string, folder: string, checkout: CheckoutRefs, expected: string, teamBranch?: string) {
      if (checkout.repository) repo = (await childRepository(repo, join(repo, checkout.repository))).repo;
      const head = commitId(expected);
      if (await sessionHead(folder, checkout, teamBranch) !== head || await status(folder))
        throw new Error("The session changed. Commit your edits and review again.");
      if (await currentBranch(repo) !== checkout.baseBranch || await status(repo))
        throw new Error("Integration needs a clean project checkout on " + checkout.baseBranch + ".");
      const ours = await resolve(repo, "HEAD");
      if (!ours) throw new Error("The project checkout has no commit.");
      const merged = await run(repo, ["merge-tree", "--write-tree", "--name-only", "--no-messages", ours, head], { ok: [0, 1] });
      if (merged.code) throw new Error("Integration conflicts in " + merged.out.trim().split("\n").slice(1).join(", ") + ". Resolve them on the session branch and review again.");
      // Apply only the previewed merge. If the destination advances in the meantime Git
      // refuses the fast-forward instead of starting a different, possibly conflicting merge.
      const common = await nodeGit().mergeBase(repo, ours, head);
      if (common === head) return;
      const tree = merged.out.trim().split("\n")[0];
      const result = common === ours ? head : (await run(repo, [
        "commit-tree", commitId(tree), "-p", ours, "-p", head, "-m", "Integrate " + checkout.branch,
      ])).out.trim();
      if (await currentBranch(repo) !== checkout.baseBranch) throw new Error("The project branch changed. Review again.");
      await run(repo, ["merge", "--ff-only", commitId(result)]);
    },
  };
}
