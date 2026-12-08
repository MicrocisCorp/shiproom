/// <reference path="./env.d.ts" />
// Agent output renders in xterm.js, the terminal VS Code uses. It writes whatever lines it is given, so
// the same component shows a recorded session and a live one. ANSI colours follow common CLI conventions.
import { useDarkAppearance } from "@shiproom/design";
import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import type { TermLine } from "@shiproom/protocol";
import "@xterm/xterm/css/xterm.css";

export type { TermLine };

// The design system's tokens, read from the page, so the terminal follows the theme it is shown in.
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const fg = (hex: string) => { const n = parseInt(hex.replace("#", ""), 16); return `\x1b[38;2;${(n >> 16) & 255};${(n >> 8) & 255};${n & 255}m`; };

// How each kind of line is coloured. On the dark terminal these are the usual CLI colours; on the light one
// they come from the tokens, so every line stays readable on paper.
type Ansi = Record<TermLine["t"], string>;
const darkAnsi: Ansi = { prompt: "\x1b[38;5;111m", out: "", tool: "\x1b[38;5;245m", ok: "\x1b[32m", warn: "\x1b[33m", err: "\x1b[31m", dim: "\x1b[38;5;241m", accent: "\x1b[1m" };
const lightAnsi = (): Ansi => ({ prompt: fg(token("--ds-accent")), out: "", tool: fg(token("--ds-fg-2")), ok: "\x1b[32m", warn: "\x1b[33m", err: "\x1b[31m", dim: fg(token("--ds-fg-3")), accent: "\x1b[1m" });
// Diff stats keep git's colours inside any line.
const diffs = (s: string, base: string) => s.replace(/\+(\d+) [−-](\d+)/g, (_m, a, d) => `\x1b[32m+${a}\x1b[0m${base} \x1b[31m−${d}\x1b[0m${base}`);

export function XTerm({ lines, live, onKey }: { lines: TermLine[]; live: boolean; onKey?: () => void }) {
  const dark = useDarkAppearance();
  const host = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const written = useRef(0);
  const ansi = useRef<Ansi>(darkAnsi);
  useEffect(() => {
    ansi.current = dark ? darkAnsi : lightAnsi();
    const t = new Terminal({
      fontFamily: "Menlo, Consolas, ui-monospace, monospace", fontSize: 11, lineHeight: 1.15,
      cursorBlink: true, cursorStyle: "block", disableStdin: true, convertEol: true, scrollback: 2000,
      theme: {
        background: token("--ds-term-bg"), foreground: token("--ds-term-fg"), cursor: token("--ds-term-fg"),
        selectionBackground: dark ? "#3a3a48" : token("--ds-surface-3"),
        ...(dark ? {} : { green: token("--ds-ok"), yellow: token("--ds-warn"), red: token("--ds-risk") }),
      },
    });
    const fit = new FitAddon();
    t.loadAddon(fit);
    t.open(host.current!);
    term.current = t;
    written.current = 0;
    let frame = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => fit.fit());
    });
    ro.observe(host.current!);
    fit.fit();
    return () => { ro.disconnect(); cancelAnimationFrame(frame); t.dispose(); term.current = null; };
  }, [dark]);
  useEffect(() => {
    const t = term.current;
    if (!t) return;
    for (const l of lines.slice(written.current)) t.writeln(`${ansi.current[l.t]}${diffs(l.s, ansi.current[l.t])}\x1b[0m`);
    written.current = lines.length;
    t.options.cursorBlink = live;
    t.write(live ? "\x1b[?25h" : "\x1b[?25l");
  }, [lines, live, dark]);
  return <div className="xterm-host" ref={host} onClick={onKey} />;
}
