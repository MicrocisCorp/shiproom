import type { ChangedFile } from "@shiproom/protocol";

// A diff usually omits unchanged lines. Only the complete addition contains the whole document.
export function documentSource({ path, add, del, diff }: ChangedFile): string | null {
  if (!/\.(md|markdown)$/i.test(path) || del !== 0 || !add || diff.length !== add + 1) return null;
  const [header, ...lines] = diff;
  if (header?.kind !== "hunk" || !/^@@ -0,0 \+1(?:,\d+)? @@/.test(header.s)) return null;
  if (!lines.every((line, i) => line.kind === "add" && line.n === i + 1)) return null;
  return lines.map((line) => line.s).join("\n");
}
