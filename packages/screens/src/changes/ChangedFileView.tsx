import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import type { ChangedFile } from "@shiproom/protocol";
import { documentSource } from "./documentSource";

const DocumentPreview = lazy(() => import("./DocumentPreview"));

export function ChangedFileView({ file, children }: { file: ChangedFile; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const [view, setView] = useState<"preview" | "diff">(file.notes.length ? "diff" : "preview");
  const source = useMemo(() => expanded ? documentSource(file) : null, [file, expanded]);
  const header = <><span className="grow break-all">{file.path}</span><span className="add">+{file.add}</span><span className="del">−{file.del}</span></>;
  if (!/\.(md|markdown)$/i.test(file.path)) return <section className="diff">
    <div className="diff-head" data-file={file.path}>{header}</div>{children}
  </section>;

  return <details className="diff changed-document" onToggle={e => setExpanded(e.currentTarget.open)}>
    <summary className="diff-head" data-file={file.path}>{header}
      {file.notes.length > 0 && <small>{file.notes.length} review {file.notes.length === 1 ? "note" : "notes"}</small>}
    </summary>
    {expanded && <>
      {source !== null && <div className="document-switch" role="group" aria-label="File view">
        <button type="button" aria-pressed={view === "preview"} onClick={() => setView("preview")}>Document preview</button>
        <button type="button" aria-pressed={view === "diff"} onClick={() => setView("diff")}>Line changes</button>
      </div>}
      {source !== null && view === "preview"
        ? <Suspense fallback={<p className="p-4" role="status">Opening document…</p>}><DocumentPreview source={source} /></Suspense>
        : children}
    </>}
  </details>;
}
