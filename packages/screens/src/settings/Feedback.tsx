import { Sheet } from "@shiproom/design";
import { ImagePlus, X } from "lucide-react";
import { useRef, useState } from "react";

async function screenshot(file: File) {
  if (!["image/png","image/jpeg","image/webp"].includes(file.type) || file.size > 20 * 1024 ** 2)
    throw Error("Choose a PNG, JPEG or WebP screenshot under 20 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [.88, .72, .55]) {
      const url = canvas.toDataURL("image/jpeg", quality);
      if (url.startsWith("data:image/jpeg;base64,") && url.length <= 2796227) return url;
    }
    throw Error("This screenshot is too large. Crop it and try again.");
  } finally { bitmap.close(); }
}

export function Feedback({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const [text, setText] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [busy, setBusy] = useState<"adding" | "sending" | null>(null);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  async function add(files: File[]) {
    if (!files.length || busy) return;
    if (files.length + images.length > 3) { setError("You can attach up to 3 screenshots. Remove one or choose fewer files."); return; }
    setBusy("adding"); setError("");
    try {
      const next: string[] = [];
      for (const file of files) next.push(await screenshot(file));
      setImages(prev => [...prev, ...next]);
    } catch (e) { setError(e instanceof Error && e.name === "Error" ? e.message : "This screenshot could not be opened."); }
    finally { setBusy(null); }
  }
  async function send() {
    if (!text.trim() || busy) return;
    setBusy("sending"); setError("");
    try { await window.shiproom!.sendFeedback!(text.trim(), images.map(url => url.slice(url.indexOf(",") + 1))); onSent(); }
    catch { setError("Your report wasn’t sent. Your draft is still here. Please try again."); setBusy(null); }
  }
  return <Sheet title="Report something" width={500} onClose={() => { if (!busy) onClose(); }}
    footer={<button className="btn primary" disabled={!!busy || !text.trim()} onClick={() => void send()}>{busy === "sending" ? "Sending…" : "Send report"}</button>}>
    <div className="grid gap-3" onPaste={e => {
      const files = Array.from(e.clipboardData.files);
      if (files.length) { e.preventDefault(); void add(files); }
    }}>
      <label className="field">Description<textarea autoFocus className="input" rows={4} maxLength={4000} disabled={busy === "sending"} placeholder="Describe a bug, request a feature, or tell us what else needs attention." value={text} onChange={e => setText(e.target.value)} /></label>
      <div className="flex items-center gap-2"><button className="btn sm" disabled={!!busy || images.length === 3} onClick={() => input.current?.click()}><ImagePlus size={14} />{busy === "adding" ? "Adding…" : "Add screenshots"}</button><span className="text-xs text-fg-3">{images.length} of 3 · Optional</span></div>
      <input ref={input} hidden type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={e => { void add(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      {!!images.length && <div className="flex gap-2">{images.map((src, i) => <div key={i} className="relative"><img width={100} height={72} className="h-[72px] w-[100px] rounded object-contain bg-surface-2" src={src} alt={`Screenshot ${i + 1}`} /><button className="absolute right-0 top-0 rounded bg-surface p-1" disabled={!!busy} aria-label={`Remove screenshot ${i + 1}`} onClick={() => setImages(images.filter((_, n) => n !== i))}><X size={12} /></button></div>)}</div>}
      <p className="text-xs text-fg-3">The Shiproom team receives your description and any screenshots you choose. Check them for sensitive information before sending.</p>
      {error && <p role="alert">{error}</p>}
    </div>
  </Sheet>;
}
