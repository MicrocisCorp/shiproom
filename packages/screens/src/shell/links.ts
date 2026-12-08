// One place that knows how to open anything mentioned in text: tasks, milestones, files, branches,
// worktrees and waiting decisions. Every link in the app goes through here.
import { useCallback } from "react";
import { openerFor } from "../host/open";
import { useStore } from "../state/store";

export function useOpen() {
  const { mission: m, dispatch, toast, state: { scripted } } = useStore();
  return useCallback(async (target: string) => {
    const [kind, ...rest] = target.split(":");
    const value = rest.join(":");
    if (target === "need-first") {
      // An agent waiting on an answer comes first: its turn stands still until the owner says.
      const ids = [...m.events.filter((e) => e.approval?.state === "waiting").map((e) => e.id), ...m.impacts.filter((x) => x.status === "pending").map((x) => x.id), ...m.decisions.filter((d) => !m.answers[d.id]).map((d) => d.id), ...(m.phase === "plan-review" ? ["plan"] : [])];
      if (ids.length) {
        dispatch({ type: "view", view: "briefing" });
        setTimeout(() => markLinked(document.getElementById(`need-${ids[0]}`)), 60);
      }
      return;
    }
    // One waiting decision, by id: the Briefing, scrolled to its card.
    if (kind === "need") {
      dispatch({ type: "view", view: "briefing" });
      setTimeout(() => markLinked(document.getElementById(`need-${value}`)), 60);
      return;
    }
    const tasks = m.milestones.flatMap(ms => ms.tasks);
    if (kind === "task" || kind === "milestone") {
      const exists = kind === "task" ? tasks.some(t => t.id === value) : m.milestones.some((_, i) => String(i + 1) === value);
      if (!exists) return toast(`This project has no ${kind} ${value}.`, "error");
      return dispatch({ type: "focus", kind, value, view: "plan" });
    }
    if (kind === "file" || kind === "folder") {
      if (kind === "file") {
        const path = value.replace(/:\d+(?::\d+|[–-]\d+)?$/, "");
        const paths = m.changeSets.flatMap(c => c.files.map(f => f.path));
        const matches = [...new Set(paths.filter(p => p === path || p.endsWith("/" + path)))];
        const exact = paths.includes(path) ? path : matches.length === 1 ? matches[0] : undefined;
        if (exact) return dispatch({ type: "focus", kind, value: exact, view: "changes" });
      }
      const open = scripted ? null : openerFor(m.meta.repo);
      if (!open) return toast(`No local ${kind} is available for ${value}.`, "error");
      const result = await open(value);
      if (result === "ambiguous") return toast(`Several files match ${value}. Use the full project-relative path.`, "warning");
      if (result !== "opened") return toast(result === "missing" ? `Could not find ${value} in this project.` : `Could not open ${value}.`, "error");
      return;
    }
    if (kind === "branch" || kind === "worktree") {
      if (kind === "worktree" && !scripted && !value.startsWith("shiproom/")) {
        const result = await openerFor(m.meta.repo)?.(value);
        if (result !== "opened") toast(`Could not open the worktree at ${value}.`, "error");
        return;
      }
      const branch = kind === "worktree" ? value.replace(/^.*worktrees\/[^/]+\//, "shiproom/") : value;
      if (branch === `shiproom/${m.meta.id}` || m.changeSets.some(c => c.branch === branch))
        return dispatch({ type: "focus", kind: "branch", value: branch, view: "changes" });
      const task = tasks.find(t => t.branch === branch);
      if (task) return dispatch({ type: "focus", kind: "task", value: task.id, view: "plan" });
      if (m.changes.some(c => c.status === "merged" && c.branch === branch))
        return dispatch({ type: "focus", kind: "branch", value: `shiproom/${m.meta.id}`, view: "changes" });
      return toast(`This project has no tracked branch named ${branch}.`, "error");
    }
    if (kind === "view") return dispatch({ type: "view", view: value as never });
  }, [m, dispatch, toast, scripted]);
}

// The item a link opened stays highlighted until you click somewhere else, so it's obvious among many.
export function markLinked(el: Element | null) {
  if (!el) return;
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
  }
  document.querySelectorAll(".linked").forEach((x) => x.classList.remove("linked"));
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("linked");
  const clear = () => { el.classList.remove("linked"); document.removeEventListener("mousedown", clear, true); };
  setTimeout(() => document.addEventListener("mousedown", clear, true), 400);
}
