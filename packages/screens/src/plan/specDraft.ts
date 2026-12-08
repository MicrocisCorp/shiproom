import { defaultMarkdownParser } from "prosemirror-markdown";

export const hints: Record<string, string> = {
  Overview: "What problem does this feature solve, and for whom?",
  "User scenarios": "Describe what someone is trying to do.",
  Requirements: "What must the feature do?",
  "Success criteria": "How will the team know it works?",
};

// Use the parser's source positions so headings inside lists, quotes and code stay in their section.
export function specDraft(source: string) {
  const normalized = source.replace(/\r\n/g, "\n");
  const prefix = normalized.match(/^(?:\uFEFF)?---\n[\s\S]*?\n(?:---|\.\.\.)(?:\n|$)/)?.[0] ?? "";
  const document = normalized.slice(prefix.length);
  const lines = document.split("\n");
  const tokens: { type: string; level: number; tag: string; map: [number, number] | null }[] = defaultMarkdownParser.tokenizer.parse(document, {});
  const headings = tokens.filter(t =>
    t.type === "heading_open" && t.level === 0 && t.map && (t.tag === "h1" || t.tag === "h2"));
  const first = headings[0];
  const titleHeading = first?.tag === "h1" && !lines.slice(0, first.map![0]).join("").trim() ? headings.shift() : undefined;
  const titleRaw = titleHeading ? lines.slice(...titleHeading.map!).join("\n") : "";
  const title = titleRaw ? defaultMarkdownParser.parse(titleRaw).textContent : "";
  let offset = titleHeading?.map?.[1] ?? 0;
  let heading = "", label = "Overview";
  const sections: { heading: string; label: string; body: string }[] = [];
  for (const next of headings) {
    const [start, end] = next.map!;
    sections.push({ heading, label, body: lines.slice(offset, start).join("\n") });
    heading = lines.slice(start, end).join("\n");
    label = defaultMarkdownParser.parse(heading).textContent;
    offset = end;
  }
  sections.push({ heading, label, body: lines.slice(offset).join("\n") });
  return { title, titleRaw, prefix, sections };
}

export function renderDraft(draft: ReturnType<typeof specDraft>, title: string, edits: Record<number, string>) {
  const heading = title === draft.title && draft.titleRaw ? draft.titleRaw :
    "# " + title.trim().replace(/[\\`*_[\]<>~#]/g, "\\$&");
  const parts = title.trim() ? [heading] : [];
  draft.sections.forEach((s, i) => {
    if (s.heading) parts.push(s.heading);
    const body = (edits[i] ?? s.body).trimEnd();
    if (body.trim()) parts.push(body.replace(/^\n+/, ""));
  });
  return draft.prefix + parts.join("\n\n") + "\n";
}

export function featurePath(title: string, paths: string[]) {
  const numbers = paths.map(path => Number(/^specs\/(\d{1,9})-/.exec(path)?.[1] ?? 0));
  const next = String(Math.max(0, ...numbers) + 1).padStart(3, "0");
  const slug = title.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 52);
  return `specs/${next}-${slug || "feature"}/spec.md`;
}
