import { useEffect, useRef, useState, type RefObject } from "react";
import type { DictationEvent } from "../host/folder";

type Phase = "idle" | "starting" | "recording" | "stopping";

export function useDictation(input: RefObject<HTMLTextAreaElement | null>, draft: string, setDraft: (text: string) => void, onToast: (message: string) => void) {
  const api = window.shiproom?.dictation;
  const [phase, setPhase] = useState<Phase>("idle");
  const current = useRef<{ id: string; before: string; after: string; stopping: boolean } | null>(null);
  const handlers = useRef({ setDraft, onToast });
  handlers.current = { setDraft, onToast };

  useEffect(() => {
    if (!api) return;
    const unsubscribe = api.listen((event: DictationEvent) => {
      const session = current.current;
      if (!session || session.id !== event.id) return;
      if (event.type === "recording") {
        if (!session.stopping) setPhase("recording");
        return;
      }
      if (event.text) handlers.current.setDraft(session.before + event.text + session.after);
      if (event.type === "partial") return;
      current.current = null;
      setPhase("idle");
      if (event.type === "error") handlers.current.onToast(event.message || "Dictation stopped.");
      if (event.text && input.current) {
        const caret = session.before.length + event.text.length;
        requestAnimationFrame(() => input.current?.setSelectionRange(caret, caret));
      }
    });
    return () => {
      unsubscribe();
      if (current.current) void api.control("cancel", current.current.id).catch(() => {});
      current.current = null;
    };
  }, [api, input]);

  function stop() {
    const session = current.current;
    if (!session || session.stopping || !api) return;
    if (phase === "starting") {
      current.current = null;
      setPhase("idle");
      void api.control("cancel", session.id).catch(() => {});
      return;
    }
    session.stopping = true;
    setPhase("stopping");
    void api.control("stop", session.id).catch(() => {
      if (current.current !== session) return;
      current.current = null;
      setPhase("idle");
      onToast("Dictation was interrupted. Your draft was kept.");
    });
  }

  function start() {
    if (current.current || !api || !input.current) return;
    const field = input.current;
    field.focus();
    const id = crypto.randomUUID();
    current.current = { id, before: draft.slice(0, field.selectionStart), after: draft.slice(field.selectionEnd), stopping: false };
    setPhase("starting");
    void api.control("start", id).catch(() => {
      if (current.current?.id !== id) return;
      current.current = null;
      setPhase("idle");
      onToast("Couldn’t start dictation. Check that another recording isn’t already open.");
    });
  }

  useEffect(() => {
    if (phase === "idle") return;
    function key(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      stop();
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });

  return { available: !!api, phase, start, stop };
}
