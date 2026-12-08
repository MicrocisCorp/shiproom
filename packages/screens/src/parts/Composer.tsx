// The one place you give instructions. Attach anything the way Claude Code and Codex allow:
// the paperclip (file picker), drag and drop anywhere on the conversation (react-dropzone),
// pasting screenshots from the clipboard, and @ to reference a project file.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useDropzone } from "react-dropzone";
import { ArrowUp, AtSign, FileCode2, FileText, Image as ImageIcon, Mic, Paperclip, Plus, Square, X } from "lucide-react";

import type { ToastKind } from "../state/store";
import { useDictation } from "./useDictation";

export interface Attachment { id: string; name: string; type: string; size: number; url?: string; content?: string; projectPath?: string }

const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const isImage = (a: Attachment) => a.type.startsWith("image/");

export function AttachmentChip({ a, onRemove, onOpen }: { a: Attachment; onRemove?: () => void; onOpen?: () => void }) {
  return (
    <span className="relative inline-flex max-w-[220px] items-center gap-2 rounded-lg border border-line bg-surface px-1.5 py-1 text-xs text-fg">
      <button onClick={onOpen} className="flex min-w-0 items-center gap-2">
        {isImage(a) && a.url ? <img src={a.url} alt="" className="h-8 w-8 shrink-0 rounded object-cover" /> :
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded bg-surface-2 text-fg-2">{a.projectPath ? <FileCode2 size={15} /> : <FileText size={15} />}</span>}
        <span className="min-w-0 text-left">
          <span className={`block truncate ${a.projectPath ? "font-mono text-[12px]" : ""}`}>{a.name}</span>
          <span className="block text-2xs text-fg-3">{a.projectPath ? "project file" : `${(a.type.split("/")[1] || "file").toUpperCase()} · ${kb(a.size)}`}</span>
        </span>
      </button>
      {onRemove && <button aria-label={`Remove ${a.name}`} onClick={onRemove} className="ml-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-fg-3 hover:bg-surface-3 hover:text-fg"><X size={12} /></button>}
    </span>
  );
}

export function Composer({ liveProject, draft, setDraft, onSend, onStop, projectFiles, composerRef, dropRoot, onToast, modelSlot, permissionSlot, placeholder }: {
  liveProject?: string; draft: string; setDraft: (s: string) => void; onSend: (text: string, files: Attachment[]) => void;
  /** Given while an answer is being written: with nothing typed, the send button stops it instead. */
  onStop?: () => void;
  projectFiles: string[]; composerRef: React.RefObject<HTMLTextAreaElement | null>; dropRoot: React.RefObject<HTMLElement | null>; onToast: (s: string, kind?: ToastKind) => void; modelSlot: ReactNode; placeholder?: string;
  /** How the agent's actions are approved, beside the composer's own buttons as in Codex. */
  permissionSlot?: ReactNode;
}) {
  const staged = useRef(new Map<string, File>());
  const sending = useRef(false);
  const [files, setFiles] = useState<Attachment[]>([]);
  const voice = useDictation(composerRef, draft, setDraft, message => onToast(message, "dictation"));
  const dictating = voice.phase !== "idle";
  const [mention, setMention] = useState<string | null>(null);
  const [preview, setPreview] = useState<Attachment | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState(false);

  const add = (list: File[]) => {
    const added = list.map(file => {
      const id = crypto.randomUUID();
      staged.current.set(id, file);
      return { id, name: file.name || "pasted-image.png", type: file.type || "application/octet-stream",
        size: file.size, url: URL.createObjectURL(file) };
    });
    setFiles(current => [...current, ...added]);
  };
  const { getRootProps, getInputProps, isDragActive } = useDropzone({ onDrop: add, noClick: true, noKeyboard: true });

  // Drop anywhere on the conversation, not just the box.
  const root = getRootProps();
  useEffect(() => {
    const el = dropRoot.current;
    if (!el) return;
    const evts = ["onDragEnter", "onDragOver", "onDragLeave", "onDrop"] as const;
    const handlers = evts.map((k) => [k.slice(2).toLowerCase(), (e: Event) => (root[k] as unknown as (e: Event) => void)?.(e)] as const);
    handlers.forEach(([n, h]) => el.addEventListener(n, h));
    return () => handlers.forEach(([n, h]) => el.removeEventListener(n, h));
  });

  const matches = useMemo(() => (mention === null ? [] : projectFiles.filter((p) => p.toLowerCase().includes(mention.toLowerCase())).slice(0, 6)), [mention, projectFiles]);
  const pickMention = (p: string) => {
    setDraft(draft.replace(/@([\w./-]*)$/, ""));
    setFiles((f) => [...f, { id: crypto.randomUUID(), name: p.split("/").pop()!, type: "text/plain", size: 0, projectPath: p }]);
    setMention(null);
    composerRef.current?.focus();
  };

  const send = async () => {
    if (dictating || sending.current || (!draft.trim() && !files.length)) return;
    sending.current = true;
    try {
      const ready: Attachment[] = [];
      for (const a of files) {
        if (!liveProject || a.projectPath) { ready.push(a); continue; }
        const file = staged.current.get(a.id);
        if (!file) throw new Error("Attach the file again before sending.");
        if (file.size > 256 * 1024 || ready.reduce((sum, item) => sum + (item.content?.length ?? 0), 0) + file.size > 256 * 1024)
          throw new Error("Attach up to 256 KB of text per message.");
        let content: string;
        try { content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
        catch { throw new Error("This provider message supports UTF-8 text files and project file references."); }
        if (content.includes("\0")) throw new Error("Attach a text file or reference a file in your project.");
        ready.push({ ...a, content, url: undefined });
      }
      onSend(draft.trim(), ready);
      for (const a of files) {
        staged.current.delete(a.id);
        if (liveProject && a.url) URL.revokeObjectURL(a.url);
      }
      setFiles(current => current.filter(a => !files.some(sent => sent.id === a.id)));
    } catch (e) { onToast(e instanceof Error ? e.message : "Could not attach the file.", "error"); }
    finally { sending.current = false; }
  };

  return (
    <div className="composer-wrap relative">
      <input {...getInputProps()} />
      <input ref={fileInput} type="file" multiple hidden onChange={(e) => { add(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      <input ref={imageInput} type="file" accept="image/*" multiple hidden onChange={(e) => { add(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      {isDragActive && (
        <div className="pointer-events-none fixed inset-0 z-40 grid place-items-center bg-accent/10 backdrop-blur-[1px]">
          <div className="rounded-xl border-2 border-dashed border-accent bg-surface px-6 py-4 text-sm text-accent">Drop to attach for the Project Lead</div>
        </div>
      )}
      {mention !== null && matches.length > 0 && (
        <div className="absolute bottom-[calc(100%-4px)] left-7 z-20 w-[420px] overflow-hidden rounded-lg border border-line-strong bg-surface shadow-lg">
          <div className="border-b border-line px-3 py-1.5 text-2xs text-fg-3">Project files</div>
          {matches.map((p) => (
            <button key={p} onMouseDown={(e) => { e.preventDefault(); pickMention(p); }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-mono text-xs text-fg hover:bg-accent-soft">
              <FileCode2 size={13} className="text-fg-3" />{p}
            </button>
          ))}
        </div>
      )}
      <div className="composer flex-col !items-stretch">
        {files.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pb-2">
            {files.map((a) => <AttachmentChip key={a.id} a={a} onOpen={() => setPreview(a)} onRemove={() => { staged.current.delete(a.id); if (a.url) URL.revokeObjectURL(a.url); setFiles(f => f.filter(x => x.id !== a.id)); }} />)}
          </div>
        )}
        <div className="flex items-end gap-2">
          <textarea ref={composerRef} rows={1} value={draft}
            readOnly={dictating}
            placeholder={placeholder ?? "Ask a question or describe a change"}
            onChange={(e) => { setDraft(e.target.value); const m = e.target.value.match(/@([\w./-]*)$/); setMention(m ? m[1] : null); }}
            onPaste={(e) => { const imgs = Array.from(e.clipboardData.files); if (imgs.length) { e.preventDefault(); add(imgs); } }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (mention !== null && matches[0]) pickMention(matches[0]); else send(); } if (e.key === "Escape") setMention(null); }}
            aria-label="Message the Project Lead" />

        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          <div className="relative">
            <button className="mic !h-7 !w-7" aria-label="Add" title="Attach files, images or a project file" aria-expanded={menu} onClick={() => setMenu(!menu)}><Plus size={15} /></button>
            {menu && (
              <div className="absolute bottom-9 left-0 z-30 w-60 overflow-hidden rounded-lg border border-line-strong bg-surface py-1 shadow-lg" onMouseLeave={() => setMenu(false)}>
                <button className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-fg hover:bg-surface-2" onClick={() => { setMenu(false); fileInput.current?.click(); }}><Paperclip size={14} className="text-fg-3" />Upload files<span className="ml-auto text-2xs text-fg-3">or drop anywhere</span></button>
                {!liveProject && <button className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-fg hover:bg-surface-2" onClick={() => { setMenu(false); imageInput.current?.click(); }}><ImageIcon size={14} className="text-fg-3" />Add images<span className="ml-auto text-2xs text-fg-3">or paste ⌘V</span></button>}
                <button className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-fg hover:bg-surface-2" onClick={() => { setMenu(false); setDraft(draft + (draft.endsWith(" ") || !draft ? "@" : " @")); setMention(""); composerRef.current?.focus(); }}><AtSign size={14} className="text-fg-3" />Reference a project file<span className="ml-auto text-2xs text-fg-3">@</span></button>
              </div>
            )}
          </div>
          {voice.available && (dictating
            ? <div className="flex items-center gap-2">
                <span role="status" className="flex items-center gap-1.5 text-xs text-fg-2">
                  {voice.phase === "recording" && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-current motion-safe:animate-pulse" />}
                  {voice.phase === "recording" ? "Recording" : voice.phase === "starting" ? "Starting microphone…" : "Finishing…"}
                </span>
                <button type="button" className="flex h-7 items-center gap-1 rounded-md border border-line px-2 text-xs font-semibold"
                  aria-label="Stop dictation" title="Stop dictation (Esc)" disabled={voice.phase === "stopping"} onClick={voice.stop}>
                  <Square size={10} fill="currentColor" />Stop
                </button>
              </div>
            : <button type="button" className="mic !h-7 !w-7" aria-label="Start dictation" title="Start dictation"
                onMouseDown={event => event.preventDefault()} onClick={voice.start}><Mic size={14} /></button>)}
          {permissionSlot}
          <div className="composer-actions ml-auto flex flex-wrap items-center justify-end gap-2">
            {modelSlot}
            {onStop && !draft.trim() && !files.length
              ? <button className="send" aria-label="Stop all project work" title="Stop all project work" onClick={onStop}><Square size={12} fill="currentColor" /></button>
              : <button className="send" aria-label="Send" onClick={send} disabled={dictating || (!draft.trim() && !files.length)}><ArrowUp size={16} /></button>}
          </div>
        </div>
      </div>
      {preview && <AttachmentViewer a={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

export function AttachmentViewer({ a, onClose }: { a: Attachment; onClose: () => void }): ReactNode {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="lightbox" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="lb-top"><div className="grow"><div className="lb-title">{a.name}</div><div className="lb-sub">{a.projectPath ?? `${a.type} · ${kb(a.size)}`}</div></div><button className="lb-close" aria-label="Close" onClick={onClose}><X size={18} /></button></div>
      <div className="lb-stage">{isImage(a) && a.url ? <img src={a.url} alt={a.name} style={{ maxWidth: "88vw", maxHeight: "78vh", borderRadius: 12 }} /> : <div className="text-sm text-fg-2">Preview not available for this file type. It's attached for the Project Lead.</div>}</div>
    </div>
  );
}
