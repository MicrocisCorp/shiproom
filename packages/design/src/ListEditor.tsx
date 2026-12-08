import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

interface Props {
  items: string[];
  onChange: (items: string[]) => void;
  placeholder: string;
  addLabel: string;
  numbered?: boolean;
}

// An editable list: edit in place, reorder, delete, add. Enter on the last row adds a new one.
export function ListEditor({ items, onChange, placeholder, addLabel, numbered }: Props) {
  const [draft, setDraft] = useState("");
  const addRef = useRef<HTMLInputElement>(null);
  const set = (i: number, v: string) => onChange(items.map((x, j) => (j === i ? v : x)));
  const del = (i: number) => onChange(items.filter((_, j) => j !== i));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const add = () => {
    const v = draft.trim();
    if (!v) return;
    onChange([...items, v]);
    setDraft("");
    addRef.current?.focus();
  };
  return (
    <div className="list-editor">
      {items.map((it, i) => (
        <div key={i} className="le-row">
          <span className="le-n">{numbered ? i + 1 : "•"}</span>
          <textarea rows={1} className="le-input le-wrap" value={it} onChange={(e) => set(i, e.target.value)} aria-label={`Item ${i + 1}`} />
          <div className="le-actions">
            <button className="btn ghost sm icon-btn" aria-label="Move up" onClick={() => move(i, -1)} disabled={i === 0}><ArrowUp size={12} /></button>
            <button className="btn ghost sm icon-btn" aria-label="Move down" onClick={() => move(i, 1)} disabled={i === items.length - 1}><ArrowDown size={12} /></button>
            <button className="btn ghost sm icon-btn danger" aria-label="Delete" onClick={() => del(i)}><Trash2 size={12} /></button>
          </div>
        </div>
      ))}
      {items.length === 0 && <div className="faint" style={{ fontSize: 12.5, padding: "6px 2px" }}>None yet.</div>}
      <div className="le-row le-add">
        <Plus size={13} className="faint" />
        <input ref={addRef} className="le-input" value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} aria-label={addLabel} />
        <button className="btn sm" onClick={add} disabled={!draft.trim()}>{addLabel}</button>
      </div>
    </div>
  );
}
