/// <reference path="./env.d.ts" />
// Code diffs use git-diff-view (GitHub-style rendering and syntax highlighting). Reviewer notes are
// attached to their lines as extend rows, the way review comments sit in a GitHub pull request.
import { useMemo, type ReactNode } from "react";
import { DiffModeEnum, DiffView } from "@git-diff-view/react";
import "@git-diff-view/react/styles/diff-view-pure.css";
import { toUnified, type DiffFile, type DiffNote } from "./unified";

const lang = (p: string) => (/\.tsx?$/.test(p) ? "tsx" : /\.py$/.test(p) ? "python" : /\.json$/.test(p) ? "json" : "plaintext");

export function CodeDiff<N extends DiffNote>({ file, dark, renderNote }: { file: DiffFile<N>; dark: boolean; renderNote: (n: N) => ReactNode }) {
  const unified = useMemo(() => toUnified(file), [file]);
  const extend = useMemo(() => {
    const byLine: Record<string, { data: N[] }> = {};
    file.notes.forEach((n) => { (byLine[String(n.line)] ??= { data: [] }).data.push(n); });
    return { newFile: byLine };
  }, [file]);
  return (
    <DiffView<N[]>
      key={file.path}
      data={{ oldFile: { fileName: file.path, fileLang: lang(file.path) }, newFile: { fileName: file.path, fileLang: lang(file.path) }, hunks: [unified] }}
      extendData={extend}
      renderExtendLine={({ data }) => <div className="diff-notes">{data.map((n) => <div key={n.text}>{renderNote(n)}</div>)}</div>}
      diffViewMode={DiffModeEnum.Unified}
      diffViewTheme={dark ? "dark" : "light"}
      diffViewHighlight
      diffViewWrap
      diffViewFontSize={12}
    />
  );
}
