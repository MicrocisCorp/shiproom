import { createContext, Fragment, useContext, useState, type ReactNode } from "react";

// What a model wrote, drawn as it meant it: paragraphs, lists, code and emphasis. Models write Markdown
// without being asked, so this reads the parts of it that show up in an answer and draws everything else as
// the text it is. It is drawn again at every word while an answer is being written, so a block that is not
// finished yet (a code fence still open) is drawn as far as it has got.
//
// A file, folder or web page it names can be opened, where the app offers to open things: a click hands it to
// the system, which opens it in the owner's own app for it. A model's text may name a file that is not there,
// so whether it is there is only known when it is opened, and said then. Nothing here is an HTML link.

type Block =
  | { kind: "p"; text: string }
  | { kind: "h"; text: string }
  | { kind: "code"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] };

const BULLET = /^\s{0,3}[-*•]\s+(.*)$/;
const NUMBER = /^\s{0,3}\d{1,3}[.)]\s+(.*)$/;
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*$/;
const FENCE = /^\s{0,3}(```|~~~)/;

export function blocks(text: string): Block[] {
  const out: Block[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => { if (para.length) out.push({ kind: "p", text: para.join("\n") }); para = []; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (FENCE.test(line)) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !FENCE.test(lines[i]); i++) code.push(lines[i]);
      out.push({ kind: "code", text: code.join("\n") });
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    const heading = line.match(HEADING);
    if (heading) { flush(); out.push({ kind: "h", text: heading[1] }); continue; }
    const item = line.match(BULLET) ?? line.match(NUMBER);
    if (item) {
      flush();
      const ordered = !BULLET.test(line);
      const last = out[out.length - 1];
      // An item follows the one before it, a blank line between them or not.
      if (last?.kind === "list" && last.ordered === ordered) last.items.push(item[1]);
      else out.push({ kind: "list", ordered, items: [item[1]] });
      continue;
    }
    // A line set in under a list item carries that item on.
    const last = out[out.length - 1];
    if (!para.length && last?.kind === "list" && /^\s{2,}\S/.test(line) && lines[i - 1]?.trim()) { last.items[last.items.length - 1] += ` ${line.trim()}`; continue; }
    para.push(line);
  }
  flush();
  return out;
}

/** How a file or page is opened: by the app around the screens, in the owner's own app for it. */
export type Opener = (target: string) => Promise<"opened" | "missing" | "ambiguous" | "refused">;
const OpenContext = createContext<Opener | null>(null);
/** Lets what a model wrote open the files and pages it names. Without it, they are drawn as text. */
export const ProseOpener = OpenContext.Provider;

// Files with these endings are taken for files when a model names one by its path in the project.
const FILE = /^(?:\.{0,2}\/)?[\w@-][\w.@-]*(?:\/[\w.@ -]+)*\.(?:md|mdx|txt|html?|pdf|png|jpe?g|gif|svg|webp|heic|ts|tsx|js|jsx|mjs|cjs|json|jsonl|css|scss|py|go|rs|swift|kt|java|rb|c|h|cpp|cs|php|sql|ya?ml|toml|csv|tsv|log|xml|mp4|mov|webm|mp3|wav|m4a|ipynb|xlsx|docx|pptx|key|numbers|pages|zip)(?::\d+(?::\d+|[–-]\d+)?)?$/i;
const PATH = /^(?:~\/|\/)[^`\n]*[^\s`]$/; // a whole path, from the top or from home; in code it may have spaces
const WEB = /^https?:\/\/[^\s<>]+$/;
const openable = (s: string) => WEB.test(s) || PATH.test(s) || FILE.test(s);

// Code, emphasis, a Markdown link, a web address, or a path from the top or from home, in running text.
const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|\[[^\]\n]+\]\([^)\s]+\)|https?:\/\/[^\s<>()]+|(?<![\w.:/~-])(?:~\/[\w.@+-]+|\/[\w.@+-]+\/[\w.@+-]+)(?:\/[\w.@+-]+)*)/g;
const TRAILING = /[.,;:!?'")\]]+$/; // the sentence's own marks after an address are not part of it

function OpenLink({ target, children, code }: { target: string; children: ReactNode; code?: boolean }) {
  const open = useContext(OpenContext);
  const [missing, setMissing] = useState<"missing" | "ambiguous" | "refused" | null>(null);
  if (!open) return code ? <code className="rounded bg-surface-2 px-1 py-px font-mono text-[0.92em] text-fg">{children}</code> : <>{children}</>;
  const label = missing === "ambiguous" ? "Multiple project files match. Ask for the full project-relative path." : missing === "missing" ? "Not found on this computer" : missing === "refused" ? "Shiproom doesn't open programs" : `Open ${target}`;
  return (
    <>
      <button
        type="button"
        title={label}
        onClick={() => { void open(target).then((r) => setMissing(r === "opened" ? null : r)).catch(() => setMissing("missing")); }}
        className={`cursor-pointer border-0 bg-transparent p-0 text-left font-[inherit] underline decoration-1 underline-offset-2 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${code ? "rounded bg-surface-2 px-1 py-px font-mono text-[0.92em]" : ""} ${missing ? "text-fg-3 decoration-dotted" : "text-accent decoration-accent/40"}`}
      >{children}</button>
      {missing && <span className="ml-1 text-xs text-fg-3">({missing === "ambiguous" ? "multiple matches" : missing === "missing" ? "not found" : "not opened"})</span>}
    </>
  );
}

function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) {
      const code = part.slice(1, -1);
      if (openable(code.trim())) return <OpenLink key={i} target={code.trim()} code>{code}</OpenLink>;
      return <code key={i} className="rounded bg-surface-2 px-1 py-px font-mono text-[0.92em] text-fg">{code}</code>;
    }
    if (part.length > 4 && ((part.startsWith("**") && part.endsWith("**")) || (part.startsWith("__") && part.endsWith("__")))) return <strong key={i} className="font-semibold text-fg">{inline(part.slice(2, -2))}</strong>;
    const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) return openable(link[2]) ? <OpenLink key={i} target={link[2]}>{link[1]}</OpenLink> : <Fragment key={i}>{link[1]}</Fragment>;
    if (i % 2 === 1 && /^(?:https?:|~\/|\/)/.test(part)) {
      const trail = part.match(TRAILING)?.[0] ?? "";
      const target = part.slice(0, part.length - trail.length);
      return <Fragment key={i}><OpenLink target={target}>{target}</OpenLink>{trail}</Fragment>;
    }
    // Only link a whole concrete filename. A glob such as src/*.test.ts describes several files.
    const words = part.split(/([\w@.*?/-]+(?:[:][\d–:-]+)?)/g);
    return <Fragment key={i}>{words.map((word, j) => {
      const path = word.replace(/\.+$/, "");
      return FILE.test(path) ? <Fragment key={j}><OpenLink target={path}>{path}</OpenLink>{word.slice(path.length)}</Fragment> : word;
    })}</Fragment>;
  });
}

export function Prose({ text }: { text: string }) {
  return (
    <div className="selectable flex flex-col gap-2 text-sm leading-[21px] text-fg">
      {blocks(text).map((b, i) => {
        if (b.kind === "code") return <pre key={i} className="m-0 overflow-x-auto rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-xs leading-[18px] text-fg"><code>{b.text}</code></pre>;
        if (b.kind === "h") return <p key={i} className="m-0 font-semibold text-fg">{inline(b.text)}</p>;
        if (b.kind === "list") {
          const items = b.items.map((item, j) => <li key={j} className="pl-0.5">{inline(item)}</li>);
          return b.ordered ? <ol key={i} className="m-0 flex list-decimal flex-col gap-1 pl-5 marker:text-fg-3">{items}</ol> : <ul key={i} className="m-0 flex list-disc flex-col gap-1 pl-5 marker:text-fg-3">{items}</ul>;
        }
        return <p key={i} className="m-0 whitespace-pre-wrap">{inline(b.text)}</p>;
      })}
    </div>
  );
}
