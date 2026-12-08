import { featureTemplate } from "./featureTemplate";
import { lazy, Suspense, useEffect, useState } from "react";
import { currentFeatureCheck, requirementCheck, specificationRevision, type MissionState, type SpecificationFile } from "@shiproom/protocol";
import { useStore } from "../state/store";

const SpecEditor = lazy(() => import("./SpecEditor"));
const Preview = lazy(() => import("../changes/DocumentPreview"));
const message = (e: unknown) => e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': Error: /, "") : "The document could not be opened.";

function Document({ file }: { file: SpecificationFile }) {
  return <section><small className="text-fg-3">{file.path} · {file.commit ? `Commit ${file.commit.slice(0, 7)}` : "Working copy"} · SHA-256 {file.digest.slice(0, 12)}</small>
    <Suspense fallback={<p>Opening document…</p>}><Preview source={file.content} /></Suspense>
  </section>;
}

export function ApprovedRequirements({ mission }: { mission: MissionState }) {
  const { dispatch } = useStore();
  const docs = mission.specification ?? [];
  const tasks = mission.milestones.flatMap(m => m.tasks);
  if (!docs.length && !mission.requirements?.length) return null;
  return <section className="mb-5 grid gap-2"><h3>Requirements</h3>
    {mission.requirements?.map(r => {
      const owners = tasks.filter(t => t.requirements?.includes(requirementCheck(r)));
      const current = currentFeatureCheck(mission, r);
      return <details id={`requirement-${r.id}`} key={r.id}><summary><b>{r.id}</b> {r.text} <small className={owners.length ? "text-fg-3" : "text-warn"}>{owners.length ? owners.map(t => t.id).join(", ") : "No task assigned"}</small> · {current?.status ?? "Unverified"}</summary>
        {mission.phase === "done" && <button className="btn sm" disabled={mission.paused || mission.featureChecks?.some(c => c.status === "checking")} onClick={() => dispatch({ type: "verify-requirement", requirement: r.id })}>Verify on project branch</button>}
        {mission.featureChecks?.filter(c => c.requirement === r.id).map(c => <p key={c.run}><b>{c.status}</b>{c !== current && <> · Earlier check{c.wording !== r.text && <> · {c.wording}</>}</>} · {c.reviewer} · <code title={c.sha}>{c.sha.slice(0, 7)}</code> {c.evidence}</p>)}
        <button className="btn sm" onClick={() => dispatch({ type: "compose", text: `Revise requirement ${r.id} (“${r.text}”). My proposed change is ` })}>Request a revision</button>
        {r.decisionIds?.map(id => {
          const d = mission.decisions.find(item => item.id === id);
          return d && <p key={id}><button className="underline" onClick={() => dispatch({ type: "focus", kind: "briefing-entry", value: "need-" + id, view: "briefing" })}>{d.title} · {d.options.find(o => o.id === mission.answers[id])?.label}</button></p>;
        })}
        {r.sourcePath && <small>{r.sourcePath}</small>}{r.sourceQuote && <blockquote>{r.sourceQuote}</blockquote>}
        {owners.map(t => <p key={t.id}><button className="underline" onClick={() => dispatch({ type: "focus", kind: "task", value: t.id, view: "plan" })}>{t.id} {t.title}</button></p>)}
      </details>;
    })}
    {docs.map(d => <details key={d.path}><summary>{d.path} · Planning copy</summary><Document file={d} /></details>)}
  </section>;
}

export function SpecificationWorkspace({ project, initial = "", onPlan, frozen, generated }: { project: string; initial?: string; frozen?: SpecificationFile[]; generated?: Record<string, string>; onPlan?: (files: SpecificationFile[]) => void }) {
  const api = window.shiproom?.specifications;
  const { dispatch } = useStore();
  const [paths, setPaths] = useState<string[]>([]);
  const [path, setPath] = useState(initial);
  const [docs, setDocs] = useState<SpecificationFile[]>([]);
  const [index, select] = useState(0);
  const [edit, setEdit] = useState<string | null>(null);
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [creating, setCreating] = useState(false);
  const file = docs[index];
  useEffect(() => {
    if (!api) return;
    let active = true;
    api.list(project).then(found => { if (active) setPaths(found); }).catch(e => { if (active) setError(message(e)); });
    return () => { active = false; };
  }, [api, project, reload]);
  useEffect(() => {
    let active = true;
    setDocs([]); select(0); setError(""); setBusy(Boolean(api && path));
    if (api && path) {
      api.read(project, path).then(result => { if (active) setDocs(result); }).catch(e => { if (active) setError(message(e)); })
        .finally(() => { if (active) setBusy(false); });
    }
    return () => { active = false; };
  }, [api, project, path, reload]);
  if (!api) return <p>Open this project in the desktop app to work with specs.</p>;
  const startEdit = (where: string, text: string, create = false) => { setCreating(create); setTarget(where); setEdit(text); setError(""); };
  const newDocument = async (kind: string, where: string, fallback: string) => {
    setError("");
    try {
      const template = await api.template(project, kind);
      const seed = template ?? generated?.[kind + ".md"] ?? fallback;
      startEdit(where, seed, true);
    } catch (e) { setError(message(e)); }
  };
  const inspect = (request: string) => {
    dispatch({ type: "say", text: request + " Give findings and trade-offs in Briefing. Ask about any consequential missing detail. This is a read-only planning review.",
      attachments: docs.map(d => ({ id: d.digest, name: d.path, size: new Blob([d.content]).size, type: "text/markdown", content: d.content })) });
    dispatch({ type: "view", view: "briefing" });
  };
  const save = async (destination: string, text: string) => {
    const original = creating ? "" : file.content;
    const content = original.includes("\r\n") && !original.replaceAll("\r\n", "").includes("\n")
      ? text.replace(/\r?\n/g, "\r\n") : text;
    const saved = await api.save(project, destination, creating ? null : file.digest, content);
    setEdit(null);
    if (!path || (creating && saved.path.endsWith("/spec.md"))) setPath(saved.path);
    setReload(r => r + 1);
  };
  return <section className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2"><label>Feature spec <select className="select" value={path} onChange={e => setPath(e.target.value)}>
        <option value="">Choose a spec</option>
        {[...new Set([...paths, ...(path ? [path] : [])])].map(p => <option key={p}>{p}</option>)}
      </select></label>
      <button className="btn" onClick={async () => {
        try { const picked = await window.shiproom?.pickSpecification?.(project); if (picked) setPath(picked); } catch (e) { setError(message(e)); }
      }}>Browse…</button>
      <button className="btn" onClick={() => newDocument("spec", "", featureTemplate())}>New spec</button></div>
      {busy && <span role="status">Reading documents…</span>}
      {file && <>
        {frozen && specificationRevision(frozen) !== specificationRevision(docs) && path === frozen[0]?.path &&
          <p role="status" className="text-warn">The working copy differs from the planning copy. Past approvals and evidence refer to the saved planning copy.</p>}
        <label>Document <select className="select" value={index} onChange={e => select(Number(e.target.value))}>{docs.map((d, i) => <option key={d.path} value={i}>{d.path}</option>)}</select></label>
        <Document file={file} />
        <div className="flex flex-wrap gap-2">
          {onPlan && <button className="btn primary" onClick={() => onPlan(docs)}>{frozen?.length ? "Replace proposal from this version" : "Plan from this spec"}</button>}
          {/^(specs\/[^/]+\/(spec|plan|tasks|research|data-model|quickstart)\.md|\.specify\/memory\/constitution\.md)$/.test(file.path) &&
            <button className="btn" onClick={() => startEdit(file.path, file.content)}>Edit document</button>}
          {docs[0].path.endsWith("/spec.md") && ["plan.md", "tasks.md"].filter(name => !docs.some(d => d.path.endsWith("/" + name))).map(name =>
            <button className="btn" key={name} onClick={() => newDocument(name.slice(0, -3), docs[0].path.replace(/spec\.md$/, name), name === "plan.md" ? "# Implementation plan\n" : "# Tasks\n")}>Create {name}</button>)}
          {!docs.some(d => d.path === ".specify/memory/constitution.md") && <button className="btn" onClick={() => newDocument("constitution", ".specify/memory/constitution.md", "# Project principles\n")}>Add project principles</button>}
          <button className="btn" onClick={() => inspect("Check these requirements for ambiguous wording, missing scenarios and measurable success criteria.")}>Check spec</button>
          {docs.some(d => d.path.endsWith("/tasks.md")) && <button className="btn" onClick={() => inspect("Compare the specification, plan and tasks. Identify contradictions, missing coverage and dependencies with source references.")}>Check consistency</button>}
          <button className="btn" onClick={() => setReload(v => v + 1)}>Reload from disk</button>
        </div>
      </>}
    {edit !== null && <Suspense fallback={<span role="status">Opening editor…</span>}>
      <SpecEditor blankSpec={creating && !target} source={edit} path={target} paths={paths} creating={creating} onSave={save} onClose={() => setEdit(null)} />
    </Suspense>}
    {error && <p role="alert" className="text-warn">{error}</p>}
  </section>;
}

export function StartPlan() {
  const { dispatch } = useStore();
  const [value, setValue] = useState("");
  return <div className="page grid gap-3"><h2>Start a plan</h2>
    <form className="grid gap-3" onSubmit={e => {
      e.preventDefault(); if (!value.trim()) return;
      dispatch({ type: "say", text: "Help me plan this feature: " + value.trim() });
      dispatch({ type: "view", view: "briefing" });
    }}><label>What should people be able to do?<textarea className="input w-full" rows={3} required value={value} onChange={e => setValue(e.target.value)} /></label>
      <div><button className="btn primary" disabled={!value.trim()}>Continue in Briefing</button></div></form>
  </div>;
}
