// Back and forward across the app, like a browser: every move to another mission, tab or linked item
// is a history entry (via the `history` library, hash-based so it also works from a packaged file:// build).
// Going back restores the mission, tab, highlighted item and the scroll position you left.
import { createHashHistory, type Location } from "history";
import type { View } from "@shiproom/protocol";

export interface NavState {
  mission: string;
  view: View;
  section?: string;
  focus: { kind: "decision" | "task" | "milestone" | "briefing-entry" | "file" | "branch" | "agent"; value: string; at: number } | null;
  scroll?: Record<string, number>;
}

export const history = createHashHistory();

// Scroll containers worth restoring, by a stable selector.
const SCROLLERS = [".content", ".feed", ".rail", ".cs-list", ".diff-pane", ".sheet-body"];

export function captureScroll(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const sel of SCROLLERS) document.querySelectorAll<HTMLElement>(sel).forEach((el, i) => { if (el.scrollTop) out[`${sel}#${i}`] = el.scrollTop; });
  return out;
}

export function restoreScroll(scroll: Record<string, number> | undefined) {
  // Two frames: one for the restored view to render, one for its content to lay out.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const sel of SCROLLERS) document.querySelectorAll<HTMLElement>(sel).forEach((el, i) => { el.scrollTop = scroll?.[`${sel}#${i}`] ?? 0; });
  }));
}

export const pathOf = (s: NavState) => `/${s.mission}/${s.view}${s.focus ? `/${s.focus.kind}/${encodeURIComponent(s.focus.value)}` : ""}`;

// Index within this session's history, so the back and forward buttons know when they can move.
let index = 0;
let top = 0;
export const canGo = () => ({ back: index > 0, forward: index < top });
export function push(s: NavState) {
  const cur = history.location as Location & { state: NavState | null };
  if (cur.state) history.replace(cur.pathname, { ...cur.state, scroll: captureScroll() });
  index += 1; top = index;
  history.push(pathOf(s), { ...s, i: index });
}
export function replace(s: NavState) { history.replace(pathOf(s), { ...s, i: index }); }
export function onPop(fn: (s: NavState) => void) {
  return history.listen(({ action, location }) => {
    if (action !== "POP" || !location.state) return;
    index = (location.state as { i?: number }).i ?? 0;
    fn(location.state as NavState);
  });
}
