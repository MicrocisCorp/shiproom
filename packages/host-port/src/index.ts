// What an engine and the adapters ask of the machine they run on. They are interfaces only, so the same
// engine runs in the desktop app (through Node) and in a test (through a few lines of memory).

/** A program that was started and is still running. */
export interface Child {
  /** Writes one line to the program. */
  write(line: string): void;
  /** Says there is nothing more to write, which lets the program finish by itself. */
  end(): void;
  /** Stops the program now. */
  kill(): void;
}

export interface SpawnOptions {
  env?: Record<string, string>;
  cwd: string;
  /** Called for every line the program prints. */
  onLine(line: string): void;
  /** Called once, when the program has ended or could not be started. `code` is null when it was stopped or never ran. */
  onExit(code: number | null, why?: string): void;
}

export interface Processes {
  /** Starts a program and reads what it prints, one line at a time. Never throws: a program that cannot start exits. */
  spawn(command: string, args: string[], options: SpawnOptions): Child;
  /**
   * Runs a program to its end and returns what it printed: `out` on its output, `err` on its error output (where
   * some tools print their status). `code` is null when it could not run or took too long.
   */
  run(command: string, args: string[], options?: { timeoutMs?: number; input?: string }): Promise<{ code: number | null; out: string; err: string }>;
  /** Where a program is on this machine, or null when it is not installed. */
  locate(command: string): Promise<string | null>;
}

/**
 * Logs, kept by name. A log only grows: entries are added at its end and never changed. An entry is any
 * value that can be written as JSON.
 */
export interface LogStore {
  /** The names of the logs that are kept. */
  list(): Promise<string[]>;
  /** A log's entries, oldest first. An unknown name is an empty log. Entries that cannot be read are left out and counted. */
  read(name: string): Promise<{ entries: unknown[]; unreadable: number }>;
  /** Adds entries at the end. Resolves once they are kept; rejects when they could not be. */
  append(name: string, entries: unknown[]): Promise<void>;
  /** Forgets a log. */
  remove(name: string): Promise<void>;
}

export interface Clock {
  /** The time in milliseconds, as Date.now() gives it. */
  now(): number;
  /** Runs `fn` once, `ms` from now. Returns the way to call it off. */
  after(ms: number, fn: () => void): () => void;
}

/** One line of a diff, as the display components draw it. `n` is its line number in the new file. */
export interface DiffLine { n?: number; kind: "ctx" | "add" | "del" | "hunk"; s: string }
/** A file a change touches. `cut` lines of its diff were left out because the diff was too long to keep. */
export interface FileDiff { path: string; add: number; del: number; diff: DiffLine[]; cut?: number }

/**
 * The owner's repositories, for the team's work (record 0008). The team works on branches of its own and in
 * worktrees outside the project: nothing here checks anything out in the owner's own folder, and nothing the
 * repository configures to run (hooks, an fsmonitor, an external diff) is run. Every method rejects with git's
 * own words when git refuses.
 */
export interface Git {
  /** The top folder of the repository `folder` is in, or null when it is in none. */
  root(folder: string): Promise<string | null>;
  /** Makes `folder` a repository with one empty first commit, for a project started in an empty folder. */
  init(folder: string): Promise<void>;
  /** The commit `ref` names, or null when it names none. */
  resolve(repo: string, ref: string): Promise<string | null>;
  /** Makes branch `name` at commit `at`. */
  branch(repo: string, name: string, at: string): Promise<void>;
  /** Checks `branch` out in a new worktree at `path`, outside the project. */
  addWorktree(repo: string, path: string, branch: string): Promise<void>;
  /** Removes a worktree the team made, even with changes in it. The branch stays. */
  removeWorktree(repo: string, path: string): Promise<void>;
  /** Commits everything changed in a worktree, as the owner's own git identity: the new commit, or null when nothing changed. */
  commitAll(worktree: string, message: string): Promise<string | null>;
  /** The newest commit both `a` and `b` grew from, or null when they share none. */
  mergeBase(repo: string, a: string, b: string): Promise<string | null>;
  /** What changed from one commit to another, file by file. */
  changedPaths(repo: string, from: string, to: string): Promise<string[]>;
  changes(repo: string, from: string, to: string): Promise<FileDiff[]>;
  /**
   * Merges branch `from` into branch `into` without checking anything out: the merge commit, or the files that
   * conflict. Refused while `into` is checked out anywhere, since moving it would leave that checkout behind.
   */
  merge(repo: string, into: string, from: string, message: string, expectedHead?: string): Promise<{ sha: string } | { conflicts: string[] }>;
  /** Brings branch `from` into the worktree's own branch, leaving any conflict in its files for the engineer to resolve. */
  mergeInto(worktree: string, from: string): Promise<{ conflicts: string[] }>;
}

/** A tool as an agent's session is shown it. */
export interface ToolInfo { name: string; title?: string; description: string; inputSchema: unknown; annotations?: Record<string, unknown> }
/** What a tool call answers the agent: text, and whether it is a refusal it should correct. */
export interface ToolResult { text: string; error?: boolean }

/** Serves Shiproom's tools to the agents' sessions, over the Model Context Protocol (record 0005). */
export interface ToolServer {
  /**
   * Opens a private address for one session's tools: the session's tool is told the address, and each call
   * to it is handed to `call`. Closing it refuses every later call.
   */
  open(tools: ToolInfo[], call: (name: string, input: unknown) => Promise<ToolResult>): Promise<{ url: string; close(): void }>;
  /** Stops serving. */
  stop(): Promise<void>;
}

export interface CheckoutRefs {
  repository?: string; // Relative path when the chosen repo is inside the project folder.
  branch: string;
  baseBranch: string;
  baseCommit: string;
}
export interface SessionWorktrees {
  create(repo: string, id: string, interactive?: boolean): Promise<(CheckoutRefs & { folder: string }) | null>;
  review(folder: string, checkout: CheckoutRefs, teamBranch?: string): Promise<{ head: string; dirty: boolean; patch: string }>;
  integrate(repo: string, folder: string, checkout: CheckoutRefs, head: string, teamBranch?: string): Promise<void>;
}
