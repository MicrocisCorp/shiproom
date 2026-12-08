// A file's diff as an agent reports it, with the notes on it. A note is whatever the caller attaches to a
// line: the diff only needs to know which line it belongs to.
import type { DiffLine } from "@shiproom/protocol";

export type { DiffLine };
export interface DiffNote { line: number; text: string }
export interface DiffFile<N extends DiffNote = DiffNote> { path: string; diff: DiffLine[]; notes: N[] }

// Annotated lines become a valid unified diff with consistent hunk headers, which is what the renderer reads.
export function toUnified(file: Pick<DiffFile, "path" | "diff">) {
  const lines = file.diff.filter((l) => l.kind !== "hunk");
  const head = file.diff.find((l) => l.kind === "hunk")?.s ?? "@@ -1 +1 @@";
  const oldStart = Number(head.match(/-(\d+)/)?.[1] ?? 1);
  const newStart = Number(head.match(/\+(\d+)/)?.[1] ?? oldStart);
  const hunks: { oldStart: number; newStart: number; body: string[]; old: number; neu: number }[] = [];
  let oldNo = oldStart, newNo = newStart;
  let cur: (typeof hunks)[number] | null = null;
  for (const l of lines) {
    const target = l.n ?? newNo;
    if (l.kind !== "del" && target > newNo) { const d = target - newNo; oldNo += d; newNo += d; cur = null; }
    if (!cur) { cur = { oldStart: oldNo, newStart: newNo, body: [], old: 0, neu: 0 }; hunks.push(cur); }
    if (l.kind === "ctx") { cur.body.push(" " + l.s); cur.old++; cur.neu++; oldNo++; newNo++; }
    else if (l.kind === "add") { cur.body.push("+" + l.s); cur.neu++; newNo++; }
    else { cur.body.push("-" + l.s); cur.old++; oldNo++; }
  }
  const header = `--- a/${file.path}\n+++ b/${file.path}\n`;
  return header + hunks.map((h) => `@@ -${h.oldStart},${h.old} +${h.newStart},${h.neu} @@\n${h.body.join("\n")}`).join("\n") + "\n";
}
