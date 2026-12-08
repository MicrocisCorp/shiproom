// Diagrams are rendered by Mermaid, themed from the design system's tokens. Agents write Mermaid source;
// the app never draws its own boxes and arrows.
import { useDarkAppearance } from "@shiproom/design";
import { useEffect, useId, useState } from "react";
import mermaid from "mermaid";

const dark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
let configured: boolean | null = null;

function configure() {
  const isDark = dark();
  if (configured === isDark) return;
  configured = isDark;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    fontFamily: css("--ds-font"),
    flowchart: { curve: "basis", padding: 12, nodeSpacing: 28, rankSpacing: 34, htmlLabels: true },
    themeCSS: `
      .node rect, .node polygon, .node path { rx: 7px; ry: 7px; filter: none !important; }
      .label small { font-family: ${css("--ds-mono")}; font-size: 12px; opacity: .75; }
      .nodeLabel { padding: 0 4px; }
    `,
    themeVariables: {
      darkMode: isDark,
      fontSize: "13px",
      background: "transparent",
      primaryColor: css("--ds-surface"),
      primaryBorderColor: css("--ds-line-strong").startsWith("rgba") ? (isDark ? "#3a3a42" : "#cfd6c8") : css("--ds-line-strong"),
      primaryTextColor: css("--ds-fg"),
      lineColor: isDark ? "#71717a" : "#96a290",
      secondaryColor: css("--ds-surface-2"),
      tertiaryColor: css("--ds-surface-2"),
      edgeLabelBackground: css("--ds-surface"),
    },
  });
}

// Shared class definitions so "added" and "removed" look the same in every diagram.
export function classDefs() {
  const isDark = dark();
  return [
    `classDef added fill:${isDark ? "#123524" : "#e5efe5"},stroke:${css("--ds-ok")},color:${css("--ds-ok")},stroke-width:1.5px`,
    `classDef removed fill:${isDark ? "#3a1717" : "#f7ebe8"},stroke:${css("--ds-risk")},color:${css("--ds-risk")},stroke-dasharray:4 3`,
    `classDef changed fill:${isDark ? "#3a2c10" : "#f7ecd3"},stroke:${css("--ds-warn")},color:${css("--ds-warn")}`,
  ].join("\n");
}

let seq = 0;
export function Diagram({ source, className }: { source: string; className?: string }) {
  const isDark = useDarkAppearance();
  const base = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    configure();
    mermaid.render(`m${base}${seq++}`, `${source}\n${classDefs()}`)
      .then(({ svg }) => { if (live) { setSvg(svg); setError(null); } })
      .catch((e: unknown) => { if (live) setError(String((e as Error)?.message ?? e)); });
    return () => { live = false; };
  }, [source, base, isDark]);
  if (error) return <pre className="text-2xs text-risk">{error}</pre>;
  return <div className={`mermaid-diagram ${className ?? ""}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}
