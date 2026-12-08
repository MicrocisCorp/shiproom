// What an agent did, as the lines it reports: its terminal, and a diff. The display components draw these.

// One line of an agent's terminal. `t` says what kind of line it is, so it can be coloured by meaning.
export interface TermLine { t: "prompt" | "out" | "tool" | "ok" | "warn" | "err" | "dim" | "accent"; s: string }

// One line of a diff. `n` is its line number in the new file, where the agent gave one.
export interface DiffLine { n?: number; kind: "ctx" | "add" | "del" | "hunk"; s: string }

/** Antigravity returns its quota notice as ordinary output followed by a successful turn end. */
export function endedAtQuota(lines: TermLine[]): boolean {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (line.t === "dim" || !line.s.trim()) continue;
    return line.t === "out" && /^⚠️? Individual quota reached\./u.test(line.s.trim());
  }
  return false;
}
