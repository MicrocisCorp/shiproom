// A command the owner runs in their own terminal, with a button that copies it. Shiproom never runs a vendor's
// installer or sign-in for the owner (docs/adr/0004), so where one is needed it hands over the exact words.
import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

export function TerminalCommand({ command, className = "" }: { command: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = async () => {
    try { await navigator.clipboard.writeText(command); } catch { return; } // nothing copied: the text is there to select
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1600);
  };
  return (
    <span className={`inline-flex min-w-0 max-w-full items-center gap-1 rounded-md border border-line bg-surface-2 py-0.5 pl-2 pr-0.5 ${className}`}>
      <code className="selectable min-w-0 truncate font-mono text-xs text-fg" title={command}>{command}</code>
      <button className="grid h-6 w-6 shrink-0 place-items-center rounded text-fg-3 hover:bg-surface-3 hover:text-fg" onClick={(e) => { e.stopPropagation(); void copy(); }}
        aria-label={copied ? "Copied" : `Copy ${command}`} title={copied ? "Copied" : "Copy"}>
        {copied ? <Check size={12} className="text-ok" /> : <Copy size={12} />}
      </button>
    </span>
  );
}
