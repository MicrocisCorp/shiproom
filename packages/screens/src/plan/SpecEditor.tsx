import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Bold, Italic, List, ListOrdered, Undo2, Redo2, FileText, X } from "lucide-react";
import { defaultMarkdownParser, defaultMarkdownSerializer, schema } from "prosemirror-markdown";
import { EditorState, type Command } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { baseKeymap, chainCommands, lift, toggleMark } from "prosemirror-commands";
import { keymap } from "prosemirror-keymap";
import { history, redo, undo } from "prosemirror-history";
import { liftListItem, sinkListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import { marked } from "marked";
import DocumentPreview from "../changes/DocumentPreview";
import { featurePath, hints, renderDraft, specDraft } from "./specDraft";
import "prosemirror-view/style/prosemirror.css";
import "./specEditor.css";

const item = schema.nodes.list_item;
const bold = toggleMark(schema.marks.strong), italic = toggleMark(schema.marks.em);
function list(name: "bullet_list" | "ordered_list"): Command {
  return (state, dispatch) => {
    const pos = state.selection.$from;
    for (let depth = pos.depth; depth > 0; depth--) {
      if (pos.node(depth).type === schema.nodes[name]) return liftListItem(item)(state, dispatch);
    }
    return wrapInList(schema.nodes[name])(state, dispatch);
  };
}
const continueCriterion: Command = (state, dispatch) => {
  const cursor = state.selection.$from;
  if (!state.selection.empty || cursor.parentOffset !== cursor.parent.content.size) return false;
  const prefix = /^(FR|SC)-\d+:\s*\S/.exec(cursor.parent.textContent)?.[1];
  if (!prefix) return false;
  let maximum = 0;
  state.doc.descendants(node => {
    if (node.type === schema.nodes.paragraph) {
      const id = /^(FR|SC)-(\d+):/.exec(node.textContent);
      if (id?.[1] === prefix) maximum = Math.max(maximum, Number(id[2]));
    }
  });
  return splitListItem(item)(state, tr => {
    const next = prefix + "-" + String(maximum + 1).padStart(3, "0");
    tr.replaceSelectionWith(schema.text(next, [schema.marks.strong.create()]), false);
    tr.setStoredMarks([]).insertText(": ").setStoredMarks([]);
    dispatch?.(tr);
  });
};
const actions = [
  { label: "Bold", icon: Bold, command: bold }, { label: "Italic", icon: Italic, command: italic },
  { label: "Bulleted list", icon: List, command: list("bullet_list") },
  { label: "Numbered list", icon: ListOrdered, command: list("ordered_list") },
  { label: "Undo", icon: Undo2, command: undo }, { label: "Redo", icon: Redo2, command: redo },
];

type FieldProps = { label: string; initial: string; onChange(value: string): void; onFocus(view: EditorView): void };

function WritingArea({ label, initial, onChange, onFocus, id }: FieldProps & { id: string }) {
  const mount = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onChange, onFocus });
  callbacks.current = { onChange, onFocus };
  useEffect(() => {
    const box = mount.current!;
    const storageKey = "shiproom:spec-field-height:" + label;
    try {
      const height = Number(localStorage.getItem(storageKey));
      if (Number.isFinite(height) && height >= 44) box.style.height = height + "px";
    } catch { /* The editor also works without saved preferences. */ }
    const observer = new ResizeObserver(() => {
      // Native CSS resizing writes an inline height. Content-driven layout does not.
      if (box.style.height) {
        try { localStorage.setItem(storageKey, String(parseFloat(box.style.height))); } catch { /* Optional preference. */ }
      }
    });
    observer.observe(box);
    const view = new EditorView(box, {
      state: EditorState.create({ doc: defaultMarkdownParser.parse(initial), plugins: [
        history(), keymap({ "Mod-b": bold, "Mod-i": italic, "Mod-z": undo, "Mod-Shift-z": redo,
          Enter: chainCommands(continueCriterion, splitListItem(item), liftListItem(item)), "Mod-]": sinkListItem(item), "Mod-[": chainCommands(liftListItem(item), lift) }), keymap(baseKeymap),
      ] }),
      attributes: { role: "textbox", "aria-multiline": "true", "aria-labelledby": id, "data-hint": hints[label] || "Write here…" },
      handleTextInput(view, from, to, text) {
        const pos = view.state.doc.resolve(from);
        if (text !== " " || from !== to || pos.parent.type !== schema.nodes.paragraph || pos.depth !== 1 || from !== pos.end()) return false;
        const marker = pos.parent.textContent;
        if (!/^([-*+]|1[.)])$/.test(marker)) return false;
        const tr = view.state.tr.delete(pos.start(), from);
        const state = view.state.apply(tr);
        const wrap = wrapInList(schema.nodes[marker.startsWith("1") ? "ordered_list" : "bullet_list"]);
        return wrap(state, wrapped => {
          for (const step of wrapped.steps) tr.step(step);
          view.dispatch(tr.scrollIntoView());
        });
      },
      nodeViews: { image: node => { const dom = document.createElement("span"); dom.textContent = node.attrs.alt || "Image"; return { dom }; } },
      handleDOMEvents: { focus: () => { callbacks.current.onFocus(view); return false; } },
      dispatchTransaction(tr) {
        view.updateState(view.state.apply(tr));
        if (tr.docChanged) {
          const value = defaultMarkdownSerializer.serialize(view.state.doc);
          callbacks.current.onChange(value);
        }
      },
    });
    return () => { observer.disconnect(); view.destroy(); };
  }, [id, initial, label]);
  return <div ref={mount} className="spec-writing-area" />;
}

// Preserve repository-only constructs (including references and comments) verbatim.
// Editable paragraphs on either side still use the ordinary writing controls.
function segments(source: string) {
  const blocks: { raw: string; protected: boolean }[] = [];
  let offset = 0;
  function append(raw: string, protectedBlock: boolean) {
    if (!raw) return;
    const last = blocks.at(-1);
    if (last && last.protected === protectedBlock) last.raw += raw;
    else blocks.push({ raw, protected: protectedBlock });
  }
  for (const token of marked.lexer(source)) {
    const at = source.indexOf(token.raw, offset);
    if (at < 0) return [{ raw: source, protected: true }, { raw: "", protected: false }];
    append(source.slice(offset, at), true);
    const special = ["table", "html", "def"].includes(token.type) || /<!--|<\/?[a-z][^>]*>|^\s*[-*+] \[[ xX]\]|~~[^\n]+~~|\]\[[^\]]*\]/im.test(token.raw);
    append(token.raw, special);
    offset = at + token.raw.length;
  }
  append(source.slice(offset), true);
  if (!blocks.length || blocks.at(-1)?.protected) blocks.push({ raw: "", protected: false });
  return blocks;
}

function withoutPreviewComments(source: string) {
  const visible: string[] = [];
  let start = 0;
  for (;;) {
    const open = source.indexOf("<!--", start);
    if (open < 0) break;
    const close = source.indexOf("-->", open + 4);
    if (close < 0) break;
    visible.push(source.slice(start, open));
    start = close + 3;
  }
  visible.push(source.slice(start));
  return visible.join("");
}

function Field({ label, initial, onChange, onFocus }: FieldProps) {
  const id = useId();
  const parts = useMemo(() => segments(initial), [initial]);
  const changes = useRef<Record<number, string>>({});
  return <section className="spec-field"><div id={id} className="spec-label">{label}</div>
    {parts.map((part, i) => part.protected ?
      <DocumentPreview key={i} source={withoutPreviewComments(part.raw)} /> :
      <WritingArea key={i} id={id} label={label} initial={part.raw} onFocus={onFocus} onChange={value => {
        changes.current[i] = value;
        onChange(parts.map((p, j) => changes.current[j] ?? p.raw).filter(v => v.trim()).join("\n\n"));
      }} />)}
  </section>;
}

export default function SpecEditor({ source, path, paths, creating, blankSpec = false, onSave, onClose }: {
  source: string; path: string; paths: string[]; creating: boolean; blankSpec?: boolean;
  onSave(path: string, content: string): Promise<void>; onClose(): void;
}) {
  const [draft] = useState(() => specDraft(source));
  const [title, setTitle] = useState(blankSpec ? "" : draft.title);
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [discard, setDiscard] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef<EditorView | null>(null);
  const [focused, setFocused] = useState(false);
  const destination = path || featurePath(title, paths);
  const dirty = title !== (blankSpec ? "" : draft.title) || Object.keys(edits).length > 0;
  const canSave = !saving && (creating || dirty) && (!!title.trim() || (!creating && !draft.title));
  const spec = !path || path.endsWith("/spec.md");
  const name = spec ? "spec" : "document";
  const close = () => { if (!saving) { if (dirty) setDiscard(true); else onClose(); } };
  useEffect(() => { const el = dialog.current!; el.showModal(); return () => el.close(); }, []);
  async function save() {
    if (!canSave) return;
    setSaving(true); setError("");
    try {
      // Keep the repository template's front matter and header metadata in the file.
      // The manual intake field is reserved for the owner's description.
      const values = blankSpec ? { ...edits, 0: [draft.sections[0].body.trim(), edits[0]].filter(Boolean).join("\n\n") } : edits;
      await onSave(destination, blankSpec || dirty ? renderDraft(draft, title, values) : source);
    } catch (e) {
      setError(e instanceof Error ? (/EEXIST/.test(e.message) ? "A file already exists there. Reopen the editor to refresh the feature list, or choose a different title." : e.message.replace(/^Error invoking remote method '[^']+': Error: /, "")) : "Saving failed. Your draft is still here.");
      setSaving(false);
    }
  }
  return <dialog ref={dialog} className="spec-dialog" aria-labelledby="spec-dialog-heading" onCancel={e => { e.preventDefault(); close(); }}
    onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !discard) { e.preventDefault(); void save(); } }}>
    <header><FileText size={17} /><h2 id="spec-dialog-heading">{creating ? "New" : "Edit"} {name}</h2><button className="icon-btn btn ghost" aria-label="Close editor" onClick={close}><X size={17} /></button></header>
    <div className="spec-scroll" inert={saving || discard}>
      <div className="spec-title"><label htmlFor="spec-title">Title</label><input id="spec-title" autoFocus value={title} onFocus={() => { active.current = null; setFocused(false); }} onChange={e => setTitle(e.target.value)} placeholder={spec ? "Name this feature" : "Name this document"} maxLength={200}/></div>
      <div className="spec-format" role="group" aria-label="Text formatting">{actions.map(a => <button key={a.label} disabled={!focused} title={a.label} aria-label={a.label} onMouseDown={e => e.preventDefault()} onClick={() => { const view = active.current; if (view) { a.command(view.state, view.dispatch); view.focus(); } }}><a.icon size={16} /></button>)}</div>
      {draft.sections.map((s, i) => <Field key={i} label={s.label} initial={blankSpec && i === 0 ? "" : s.body} onFocus={view => { active.current = view; setFocused(true); }} onChange={value => setEdits(prev => ({ ...prev, [i]: value }))} />)}
    </div>
    <footer>{error && <p role="alert">{error}</p>}
      {discard ? <><span>Discard your unsaved changes?</span><button key="keep-writing" autoFocus className="btn primary" onClick={() => setDiscard(false)}>Keep writing</button><button className="btn danger" onClick={onClose}>Discard</button></> :
      <><small title={destination}>{title.trim() || path ? destination : "Saved in the project’s specs folder"}</small><button className="btn" disabled={saving} onClick={close}>Cancel</button><button className="btn primary" disabled={!canSave} onClick={save}>{saving ? "Saving…" : creating ? "Create " + name : "Save changes"}</button></>}
    </footer>
  </dialog>;
}
