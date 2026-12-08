import { createContext, Fragment, useContext, type ReactNode } from "react";

// Agent-written text, rendered with the conventions people already know from git, GitHub and editors.
// Explicit markup: **fact**  ++good++  !!attention!!  [[label|target]]
// Recognised automatically, so no message has to remember to mark them up:
//   +48 −6        diff stat, additions green and deletions red, monospace
//   2.4           plan task id, links to the task
//   milestone 3   links to the milestone
//   useWordClock.ts, src/audio/load.ts   files, monospace, open the diff
//   shiproom/2.4-word-highlight            branches, monospace, open the change
//   ~/.shiproom/worktrees/…                worktrees, monospace, open in Finder
//   24 of 24, 41 passed, 0 differences   passing results in green; "3 failed" in red

export type OnLink = (target: string) => void;

// What a link does is the screen's business, not the text's: whoever shows agent-written text provides the
// opener once, here, and every Rich below it uses it. With no opener the links are drawn and do nothing.
export const OpenLink = createContext<OnLink | undefined>(undefined);

const AUTO = new RegExp(
  [
    String.raw`(?<diff>(?<!\+)[+＋]\d[\d,]*\s*[−-]\d[\d,]*(?:\s*lines?)?)`,
    String.raw`(?<branch>\bshiproom\/[\w.\-\/]+[\w])`,
    String.raw`(?<worktree>~\/[\w.\-\/]+[\w…])`,
    String.raw`(?<file>(?<![\w./-])[\w.\-/]+\.(?:tsx?|jsx?|py|md|json|swift|kt|m4a|yml|yaml|css|html|go|rs|sh|sql|toml|cjs|mjs)\b(?::\d+(?::\d+|[–-]\d+)?)?)`,
    String.raw`(?<milestone>\bmilestone \d+\b)`,
    String.raw`(?<task>\b\d+\.\d+\b(?!\s*(?:s|ms|MB|KB|GB|%|days?)\b))`,
    String.raw`(?<pass>\b(?<pa>\d+) of \k<pa>\b|\b\d+ passed\b|\b0 differences\b|\b0 customer-facing errors\b)`,
    String.raw`(?<fail>\b\d+ failed\b)`,
  ].join("|"),
  "g",
);

const linkCls = "cursor-pointer underline decoration-fg-3/40 underline-offset-2 hover:decoration-current";

function auto(text: string, onLink: OnLink | undefined, keyBase: string, inert = false): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(AUTO)) {
    const g = m.groups!;
    const i = m.index!;
    if (i > last) out.push(text.slice(last, i));
    const k = `${keyBase}-${i}`;
    // Inside an explicit [[label|target]] link the text is already a button: style it, never nest another button.
    const link = (target: string, label: string, mono = true) => inert || !onLink ? <span key={k} className={mono ? "font-mono text-[0.92em]" : undefined}>{label}</span> : (
      <button key={k} onClick={(e) => { e.stopPropagation(); onLink?.(target); }} className={`${mono ? "font-mono text-[0.92em]" : ""} text-accent/90 ${linkCls}`}>{label}</button>
    );
    if (g.diff) {
      const [, add, del] = g.diff.match(/[+＋](\d[\d,]*)\s*[−-](\d[\d,]*)/)!;
      const stat = <><span className="text-ok">+{add}</span> <span className="text-risk">−{del}</span>{/lines?/.test(g.diff) ? <span className="font-sans text-[1.087em]"> lines</span> : ""}</>;
      // "+48 −6 lines in useWordClock.ts": the stat opens that file's diff, as on GitHub.
      const file = text.slice(i + m[0].length).match(/^\s+in\s+([\w\-\/]+\.\w+)/)?.[1];
      out.push(file && !inert && onLink
        ? <button key={k} onClick={(e) => { e.stopPropagation(); onLink?.(`file:${file}`); }} className={`font-mono text-[0.92em] ${linkCls}`}>{stat}</button>
        : <span key={k} className="font-mono text-[0.92em]">{stat}</span>);
    } else if (g.branch) out.push(link(`branch:${g.branch}`, g.branch));
    else if (g.worktree) out.push(link(`worktree:${g.worktree}`, g.worktree));
    else if (g.file) out.push(link(`file:${g.file}`, g.file));
    else if (g.milestone) out.push(link(`milestone:${g.milestone.split(" ")[1]}`, g.milestone, false));
    else if (g.task) out.push(link(`task:${g.task}`, g.task));
    else if (g.pass) out.push(<span key={k}>{g.pass}</span>);
    else if (g.fail) out.push(<span key={k} className="text-risk">{g.fail}</span>);
    last = i + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Rich({ text, onLink: given }: { text: string; onLink?: OnLink }) {
  const fromContext = useContext(OpenLink);
  const onLink = given ?? fromContext;
  const parts: string[] = [];
  const markers = /\[\[|\*\*[^*]+\*\*|\+\+[^+]+\+\+|!![^!]+!!/g;
  let last = 0;
  let closingBracket = -1;
  let match: RegExpExecArray | null;
  while ((match = markers.exec(text)) !== null) {
    let end = match.index + match[0].length;
    if (match[0] === "[[") {
      if (closingBracket < end) {
        closingBracket = text.indexOf("]", end);
        if (closingBracket < 0) closingBracket = text.length;
      }
      if (closingBracket === end || text[closingBracket + 1] !== "]") continue;
      end = closingBracket + 2;
    }
    parts.push(text.slice(last, match.index), text.slice(match.index, end));
    last = end;
    markers.lastIndex = end;
  }
  parts.push(text.slice(last));
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith("[[")) {
          const [label, target] = p.slice(2, -2).split("|");
          if (!target || !onLink) return <Fragment key={i}>{label}</Fragment>;
          const tone = target?.startsWith("need") ? "text-warn" : "text-accent/90";
          return <button key={i} onClick={(e) => { e.stopPropagation(); onLink?.(target); }} className={`inline ${tone} ${linkCls}`}>{auto(label, undefined, `${i}`, true)}</button>;
        }
        if (p.startsWith("**")) return <span key={i} className="text-fg">{auto(p.slice(2, -2), onLink, `${i}`)}</span>;
        if (p.startsWith("++") && p.endsWith("++") && p.length > 4) return <span key={i} className="text-fg">{auto(p.slice(2, -2), onLink, `${i}`)}</span>;
        if (p.startsWith("!!")) return <span key={i} className="text-warn">{auto(p.slice(2, -2), onLink, `${i}`)}</span>;
        return <Fragment key={i}>{auto(p, onLink, `${i}`)}</Fragment>;
      })}
    </>
  );
}
