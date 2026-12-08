// Side panes the owner sizes: drag the edge to make one wider or narrower, and the window opens at that size
// next time. The project list can also be closed and opened again (⌘B), and stays as it was left.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

export interface PaneSize { initial: number; min: number; max: number }

const clamp = (n: number, { min, max }: PaneSize) => Math.min(max, Math.max(min, Math.round(n)));

// Kept in the window's own storage. Anything unreadable there (an old value, storage turned off) is the default.
function stored<T>(key: string, fallback: T, valid: (x: unknown) => x is T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const value: unknown = JSON.parse(raw);
    return valid(value) ? value : fallback;
  } catch { return fallback; }
}
function keep(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or off: the size lasts until the window closes */ }
}
const isNumber = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isFlag = (x: unknown): x is boolean => typeof x === "boolean";

/** A pane's width, as the owner last left it. */
export function usePaneWidth(name: string, size: PaneSize) {
  const key = `shiproom.pane.${name}`;
  const [width, set] = useState(() => clamp(stored(key, size.initial, isNumber), size));
  // Saved once the width settles, not on every frame of a drag.
  useEffect(() => { const t = setTimeout(() => keep(key, width), 150); return () => clearTimeout(t); }, [key, width]);
  const setWidth = useCallback((n: number) => set(clamp(n, size)), [size]);
  return [width, setWidth] as const;
}

/** Whether a pane is open, as the owner last left it. */
export function usePaneOpen(name: string, initial = true) {
  const key = `shiproom.pane.${name}.open`;
  const [open, set] = useState(() => stored(key, initial, isFlag));
  useEffect(() => keep(key, open), [key, open]);
  return [open, set] as const;
}

const STEP = 16; // one arrow key press; with Shift, four
const PAGE = STEP * 4;

/**
 * The edge of a pane, to drag. `side` is where the pane is: a pane on the left grows as the edge moves right,
 * one on the right as it moves left. It is a separator the keyboard can move too, and a double-click puts the
 * pane back to its first width.
 */
export function PaneEdge({ side, width, size, onWidth, label, style }: {
  side: "left" | "right"; width: number; size: PaneSize; onWidth: (n: number) => void; label: string; style?: CSSProperties;
}) {
  const from = useRef<{ id: number; target: HTMLDivElement; x: number; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const toward = side === "left" ? 1 : -1;

  const finish = useCallback((id?: number) => {
    const drag = from.current;
    if (!drag || (id !== undefined && drag.id !== id)) return;
    from.current = null;
    setDragging(false);
    if (drag.target.hasPointerCapture(drag.id)) drag.target.releasePointerCapture(drag.id);
  }, []);

  useEffect(() => {
    if (!dragging) return;
    // While dragging, the whole window shows the resize cursor and nothing in it gets selected.
    document.documentElement.classList.add("pane-resizing");
    const blur = () => finish();
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("blur", blur);
      document.documentElement.classList.remove("pane-resizing");
    };
  }, [dragging, finish]);

  return (
    <div
      role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0}
      aria-valuenow={width} aria-valuemin={size.min} aria-valuemax={size.max}
      className={`pane-edge ${side} ${dragging ? "dragging" : ""}`} style={style}
      title="Drag to resize · double-click to reset"
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0 || !(e.buttons & 1)) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { id: e.pointerId, target: e.currentTarget, x: e.clientX, width };
        setDragging(true);
      }}
      onPointerMove={(e) => {
        const drag = from.current;
        if (!drag || drag.id !== e.pointerId) return;
        if (!(e.buttons & 1)) { finish(e.pointerId); return; }
        onWidth(drag.width + (e.clientX - drag.x) * toward);
      }}
      onPointerUp={(e) => finish(e.pointerId)}
      onPointerCancel={(e) => finish(e.pointerId)}
      onLostPointerCapture={(e) => finish(e.pointerId)}
      onDoubleClick={() => onWidth(size.initial)}
      onKeyDown={(e) => {
        const by = e.shiftKey ? PAGE : STEP;
        const grow = side === "left" ? "ArrowRight" : "ArrowLeft";
        const shrink = side === "left" ? "ArrowLeft" : "ArrowRight";
        if (e.key === grow) onWidth(width + by);
        else if (e.key === shrink) onWidth(width - by);
        else if (e.key === "Home") onWidth(size.min);
        else if (e.key === "End") onWidth(size.max);
        else if (e.key === "Enter") onWidth(size.initial);
        else return;
        e.preventDefault();
      }}
    />
  );
}
