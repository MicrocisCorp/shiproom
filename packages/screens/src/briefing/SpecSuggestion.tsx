import { lazy, Suspense, useState } from "react";
import type { MissionState, SpecificationFile } from "@shiproom/protocol";
import { specificationRevision } from "@shiproom/protocol";
import { useStore } from "../state/store";

const Editor = lazy(() => import("../plan/SpecEditor"));
const Preview = lazy(() => import("../changes/DocumentPreview"));
type Suggestion = NonNullable<MissionState["specSuggestions"]>[number];

export function SpecSuggestion({ suggestion: s }: { suggestion: Suggestion }) {
  const { mission, dispatch } = useStore();
  const api = window.shiproom?.specifications;
  const [edit, setEdit] = useState<{ paths: string[]; file?: SpecificationFile }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const source = "# " + s.title + "\n\n" + s.body;
  const open = async (plan = false) => {
    if (!api) return;
    setBusy(true); setError("");
    try {
      const docs = s.savedPath ? await api.read(mission.meta.id, s.savedPath) : [];
      if (plan) dispatch({ type: "plan-from-spec", suggestionId: s.id, path: docs[0].path, revision: specificationRevision(docs) });
      else setEdit({ paths: await api.list(mission.meta.id), file: docs[0] });
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  };
  if (s.dismissed) return <small>Draft discarded · {s.title}</small>;
  return <section className="decision">
    <details><summary><strong>{s.title}</strong> · {s.savedPath ? "Saved spec" : "Suggested spec"}</summary>
      {s.savedPath && <small>Original suggestion · {s.savedPath}</small>}
      <Suspense fallback={null}><Preview source={s.body} /></Suspense>
    </details>
    <div className="decision-foot">
      <button className={s.savedPath || discarding ? "btn" : "btn primary"} disabled={busy || !api} onClick={() => open()}>{s.savedPath ? "Edit working copy" : "Edit draft"}</button>
      {s.savedPath ? (["ready", "drafting", "plan-review"].includes(mission.phase) && <button className="btn" disabled={busy || !api || mission.paused} onClick={() => open(true)}>Plan from spec</button>) :
        discarding ? <><button autoFocus className="btn primary" onClick={() => setDiscarding(false)}>Keep draft</button><button className="btn danger" onClick={() => dispatch({ type: "resolve-spec-suggestion", id: s.id })}>Confirm discard</button></> :
        <button className="btn ghost danger" onClick={() => setDiscarding(true)}>Discard draft</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {edit && api && <Suspense fallback={null}><Editor source={edit.file?.content ?? source} path={edit.file?.path ?? ""} paths={edit.paths} creating={!edit.file} onClose={() => setEdit(undefined)}
      onSave={async (path, content) => {
        const saved = await api.save(mission.meta.id, path, edit.file?.digest ?? null, content);
        if (!s.savedPath) dispatch({ type: "resolve-spec-suggestion", id: s.id, savedPath: saved.path });
        setEdit(undefined);
      }} /></Suspense>}
  </section>;
}
