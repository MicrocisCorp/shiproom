import { useEffect, useState, type CSSProperties } from "react";
import { Check, X, MessageSquare, GitBranch, GitCommitHorizontal, FolderTree, FileText } from "lucide-react";
import { type Commit } from "@shiproom/protocol";
import { Star, useDarkAppearance } from "@shiproom/design";
import type { ChangeSet } from "@shiproom/protocol";
import { useStore } from "../state/store";
import { CodeDiff } from "@shiproom/catalog";
import { ChangedFileView } from "./ChangedFileView";
import { ReviewRun } from "./ReviewRun";
import { NoteThread } from "./NoteThread";
import { markLinked, useOpen } from "../shell/links";
import { PaneEdge, usePaneWidth, type PaneSize } from "../shell/panes";

// The list of change sets beside the diff, as wide as the owner drags it.
const LIST: PaneSize = { initial: 300, min: 240, max: 520 };


const stateChip: Record<ChangeSet["state"], { cls: string; label: string }> = {
  ready: { cls: "green", label: "Every check met · merging" },
  "changes-requested": { cls: "amber", label: "Fix in progress" },
  reviewing: { cls: "accent", label: "In review" },
};

export function Changes() {
  const dark = useDarkAppearance();
  const open = useOpen();
  const { state, mission } = useStore();
  const [listWidth, setListWidth] = usePaneWidth("changes", LIST);
  const sets = mission.changeSets;
  const [csId, setCsId] = useState<string | undefined>(sets[0]?.id ?? "project");
  const cs = csId === "project" ? undefined : sets.find((c) => c.id === csId) ?? sets[0];
  const projectLog: Commit[] = mission.repoLog ?? [];
  const projectBranch = `shiproom/${mission.meta.id}`;
  // The chip follows the review where the review knows more than the change's state does.
  const chipFor = (c: ChangeSet) => {
    const rv = mission.reviews[c.id];
    if (rv?.stage === "owner") return <span className="chip amber">Needs your decision</span>;
    if (rv?.waived) return <span className="chip">Merging on your decision</span>;
    return <span className={`chip ${stateChip[c.state].cls}`}>{c.state === "changes-requested" && <Star />}{stateChip[c.state].label}</span>;
  };
  const commitsOn = (branch: string): Commit[] => mission.branchLog?.[branch] ?? [];
  const [filePath, setFilePath] = useState(cs?.files[0]?.path);
  // Arriving from a file or branch link: select that change and file.
  useEffect(() => {
    const f = state.focus;
    if (!f || Date.now() - f.at > 2000 || (f.kind !== "file" && f.kind !== "branch")) return;
    if (f.kind === "branch" && f.value === projectBranch) { setCsId("project"); return; }
    const hit = sets.find((c) => (f.kind === "branch" ? c.branch === f.value : c.files.some((x) => x.path === f.value)));
    if (!hit) return;
    setCsId(hit.id);
    const path = f.kind === "file" ? hit.files.find((x) => x.path === f.value)!.path : hit.files[0]?.path;
    setFilePath(path);
    if (path) setTimeout(() => {
      markLinked(document.querySelector(`.file-row[data-file="${CSS.escape(path)}"]`));
    }, 60);
  }, [state.focus]);
  const file = cs ? cs.files.find((f) => f.path === filePath) ?? cs.files[0] : undefined;

  return (
    <div className="changes" style={{ "--list-w": `${listWidth}px` } as CSSProperties}>
      {/* On the grid, not in the list, so it stays put while the list scrolls. */}
      <PaneEdge side="left" width={listWidth} size={LIST} onWidth={setListWidth} label="Change list width" style={{ left: `calc(${listWidth}px - 7px)`, right: "auto" }} />
      <div className="cs-list">
        <h3 className="cs-heading">Project branch</h3>
        <button type="button" className={`cs ${csId === "project" ? "active" : ""}`} aria-pressed={csId === "project"} onClick={() => setCsId("project")}>
          <span className="cs-branch" title={projectBranch}><GitBranch size={13} /><span>{projectBranch}</span></span>
          <span className="cs-meta">{projectLog.length} {projectLog.length === 1 ? "merge" : "merges"} · Separate from main</span>
        </button>
        <h3 className="cs-heading">Agent branches <span>{sets.length}</span></h3>
        {sets.length === 0 && <div className="px-2.5 text-xs text-fg-3">No active branches</div>}
        {sets.map((c) => {
          const commits = commitsOn(c.branch).length;
          const selected = c === cs;
          return <div key={c.id}>
            <button type="button" data-cs={c.id} className={`cs ${selected ? "active" : ""}`} aria-pressed={selected} title={c.branch}
              onClick={() => { setCsId(c.id); setFilePath(c.files[0]?.path); }}>
              <span className="cs-t">{c.task}</span>
              <span className="cs-meta">{c.author}</span>
              <span className="cs-summary">{chipFor(c)}<span>{commits} {commits === 1 ? "commit" : "commits"} · {c.files.length} {c.files.length === 1 ? "file" : "files"}</span></span>
            </button>
            {selected && c.files.map((f) => (
              <button type="button" key={f.path} data-file={f.path} title={f.path} aria-pressed={f === file} className={`file-row ${f === file ? "active" : ""}`} onClick={() => setFilePath(f.path)}>
                <FileText size={13} aria-hidden="true" />
                <span className="file-name">{f.path.split("/").pop()}</span>
                {f.notes.length > 0 && <MessageSquare size={11} aria-label="Has review notes" />}
                {f.add > 0 && <span className="add">+{f.add}</span>}
                {f.del > 0 && <span className="del">−{f.del}</span>}
              </button>
            ))}
          </div>;
        })}
      </div>

      <div className="diff-pane">
        {!cs || !file ? <ProjectBranch branch={projectBranch} log={projectLog} /> : <>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 560, letterSpacing: "-0.01em" }}>{cs.task}</h2>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-2">
          <span className="inline-flex items-center gap-1 font-mono text-[12.5px]"><GitBranch size={11} className="text-fg-3" />{cs.branch} → {projectBranch}</span>
          {cs.worktree && <button className="inline-flex items-center gap-1 font-mono text-[12.5px] hover:text-fg" title="Open worktree folder" onClick={() => open(`folder:${cs.worktree}`)}><FolderTree size={11} className="text-fg-3" />{cs.worktree}</button>}
        </div>
        {(() => {
          const failedChecks = (mission.reviews[cs.id]?.reviewers ?? []).flatMap((r) => r.checks.filter((c) => c.state === "fail").map((c) => `${r.title}: ${c.text.toLowerCase()}`));
          const notes = cs.files.flatMap((f) => f.notes);
          const openMust = notes.filter((x) => x.status === "open" && x.severity !== "low" && x.severity !== "praise").length;
          const fixing = notes.filter((x) => x.status === "fixing").length;
          const openSugg = notes.filter((x) => x.status === "open" && x.severity === "low").length;
          const blockers = [...failedChecks, ...(openMust ? [`${openMust} open must-fix note${openMust > 1 ? "s" : ""}`] : []), ...(fixing ? [`${fixing} note being fixed`] : [])];
          if (!blockers.length) blockers.push(...cs.reviews.filter((r) => r.verdict === "changes").map((r) => `${r.role} requested changes`));
          const pending = cs.checks.filter((c) => c.state !== "pass").map((c) => c.name).concat(cs.reviews.filter((r) => r.verdict === "pending").map((r) => r.role));
          return (
            <div className={`mt-2.5 text-xs ${blockers.length ? "text-warn" : pending.length ? "text-fg-2" : "text-ok"}`}>
              {blockers.length ? `Not merged yet. Not met: ${blockers.join("; ")}.` : pending.length ? `Waiting for: ${pending.join(", ")}.` : `Every check met. The Project Lead is merging it into ${projectBranch}.${openSugg ? ` ${openSugg} open suggestion${openSugg > 1 ? "s" : ""} (not blocking).` : ""}`}
            </div>
          );
        })()}
        <div className="review-strip">
          {cs.checks.map((c) => (
            <span key={c.name} className={`chip ${c.state === "pass" ? "green" : c.state === "fail" ? "red" : ""}`}>
              {c.state === "pass" ? <Check size={11} /> : c.state === "fail" ? <X size={11} /> : <Star />} {c.name} {c.state === "pass" ? "passed" : c.state === "fail" ? "failed" : "running"}
            </span>
          ))}

        </div>

        <div className="mb-4"><ReviewRun csId={cs.id} /></div>
        <CommitList title="Commits on this branch" log={commitsOn(cs.branch)} />
        <ChangedFileView key={cs.id + "/" + file.path} file={file}>
          {file.diff.length === 0 ? (
            <div style={{ padding: 18, color: "var(--ds-fg-3)", fontFamily: "var(--ds-font)" }}>No line-by-line changes are available for this file.</div>
          ) : (
            <CodeDiff file={file} dark={dark} renderNote={(n) => <NoteThread n={n} csId={cs.id} path={file.path} blocking={cs.state === "changes-requested" || n.status === "open" && n.severity !== "low"} />} />
          )}
        </ChangedFileView>
        </>}
      </div>
    </div>
  );
}

function CommitList({ title, log }: { title: string; log: Commit[] }) {
  if (!log.length) return null;
  return (
    <section className="mb-4">
      <div className="mb-1 text-xs text-fg-2">{title} · {log.length}</div>
      <ul className="list-none overflow-hidden rounded-lg border border-line">
        {log.map((c) => (
          <li key={c.sha} className="flex items-center gap-2.5 border-b border-line px-3 py-1.5 text-xs last:border-0">
            <GitCommitHorizontal size={13} className="shrink-0 text-fg-3" />
            <span className="min-w-0 flex-1 truncate text-fg">{c.message}</span>
            <span className="shrink-0 text-fg-3">{c.author}</span>
            <span className="shrink-0 tabular-nums"><span className="text-ok">+{c.add}</span> <span className="text-risk">−{c.del}</span></span>
            <span className="w-[54px] shrink-0 font-mono text-[12px] text-fg-3">{c.sha}</span>
            <span className="w-[44px] shrink-0 text-right text-fg-3">{c.time}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// The project branch: every merge the Project Lead made, newest first. Watch-only.
function ProjectBranch({ branch, log }: { branch: string; log: Commit[] }) {
  return (
    <>
      <h2 className="m-0 font-mono text-[15px] font-normal">{branch}</h2>
      <p className="mb-3 mt-1 text-xs text-fg-2">Agent branches land here when every check is met; the Project Lead does the merge. Your main branch is untouched until you ship.</p>
      <CommitList title="Merges" log={log} />
    </>
  );
}
