import { useMemo } from "react";
import { Marked } from "marked";
import DOMPurify from "dompurify";

// This is a read-only view of repository text. Raw HTML is displayed literally.
// No embedded asset is fetched, and links cannot navigate the desktop window.
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const markdown = new Marked({ gfm: true, renderer: {
  checkbox: ({ checked }) => checked ? "☑ " : "☐ ",
  html: (token) => escape(token.text),
  image: (token) => escape(token.text || "Image"),
} });

export default function DocumentPreview({ source }: { source: string }) {
  const html = useMemo(() => ({ __html: DOMPurify.sanitize(markdown.parse(source, { async: false }), {
    ALLOWED_TAGS: ["h1", "h2", "h3", "h4", "h5", "h6", "p", "ol", "ul", "li", "strong", "em", "del", "blockquote", "code", "pre", "hr", "br", "table", "thead", "tbody", "tr", "th", "td"],
    ALLOWED_ATTR: ["start"], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
  }) }), [source]);
  return <article aria-label="Document preview" className="change-document" dangerouslySetInnerHTML={html} />;
}
