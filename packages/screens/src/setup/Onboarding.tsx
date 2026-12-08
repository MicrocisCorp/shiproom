import { providerIdentity } from "@shiproom/protocol";
import { availableChoice } from "@shiproom/protocol";
// First run and "Add a project" are one journey: open a code folder, choose the team (who makes the changes
// and who reviews them), see the path every task takes. That is all setup asks. What to build is never typed
// into a form: the project opens on the Briefing, where the owner tells the Project Lead what they
// want and it proposes a ticket, a milestone or a plan to approve. The first run adds the welcome and stands
// in for the app until it is done; later projects open the same steps over the app.
//
// An engine that runs only the Project Lead has no team to choose and no path to show, so there setup is the
// folder alone: the owner opens it and is talking to the Project Lead.
import type { ProviderId } from "@shiproom/domain";
import { useEffect, useRef, useState, type ReactNode, type RefObject, type CSSProperties } from "react";
import { ArrowLeft, ArrowRight, Check, FileText, FolderGit2, FolderOpen, CircleGauge, GitBranch, Info, Layers, Package, Pencil, Plus, SlidersHorizontal, TriangleAlert, Users, Workflow, X } from "lucide-react";
import { ModelSwitch } from "../parts/ModelSwitch";
import { ProviderFix, ProviderSteps } from "../parts/ProviderFix";
import { Segmented, Star } from "@shiproom/design";
import { ProviderMark, RoleAvatar } from "../parts/identity";
import { TeamRoom } from "./TeamRoom";
import { TeamSimulation } from "./TeamSimulation";
import { ReworkLoop } from "./ReworkLoop";
import { accessOf, type AgentTemplate } from "@shiproom/domain";
import { blankAgent } from "@shiproom/role-packs";
import { providerIssue } from "@shiproom/protocol";
import { AgentEditorSheet, type AgentDraft } from "../team/AgentEditor";
import { hasSystemDialog, onboarded, openFolder, type FolderScan, type OpenMode } from "../host/folder";
import { useStore } from "../state/store";

type StepId = "start" | "team" | "flow";
const STEPS: { id: Exclude<StepId, "start">; label: string }[] = [
  { id: "team", label: "Team" },
  { id: "flow", label: "How they work" },
];

// Each starting team has an icon for what it is: a full team that ships a product, two agents that check
// each other, or the owner's own pick.
const presets: { id: string; name: string; icon: ReactNode; ids: string[] }[] = [
  { id: "app", name: "Product build", icon: <Package size={14} />, ids: ["orchestrator", "lead", "implementor", "qa", "ux"] },
  { id: "lean", name: "Lean pair", icon: <Users size={14} />, ids: ["orchestrator", "lead", "implementor"] },
  { id: "custom", name: "Custom", icon: <SlidersHorizontal size={14} />, ids: ["orchestrator", "implementor"] },
];

type Choice = { model: string; provider: ProviderId; reasoning: string };
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const count = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

export function Onboarding({ firstRun }: { firstRun: boolean }) {
  const { state, dispatch } = useStore();
  const [step, setStep] = useState<StepId>("start");
  const [folder, setFolder] = useState<FolderScan | null>(null);
  const [opening, setOpening] = useState<OpenMode | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [preset, setPreset] = useState("app");
  const [chosen, setPicked] = useState<string[]>(presets[0].ids);
  const [choice, setChoice] = useState<Record<string, Choice>>({});
  // The library seeds the list; what the owner changes or adds here belongs to this project (decision 6):
  // an edited agent replaces its library version on this team, and the library itself stays as it is.
  const [edits, setEdits] = useState<Record<string, AgentDraft>>({});
  const [added, setAdded] = useState<AgentDraft[]>([]);
  const [editing, setEditing] = useState<{ id: string } | { draft: AgentDraft } | null>(null);
  const agents: AgentDraft[] = [...state.templates.map((t) => edits[t.id] ?? t), ...added];
  // A preset can name a template that was since deleted from the library: it is simply not on the team.
  const picked = chosen.filter((id) => agents.some((t) => t.id === id));
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const heading = useRef<HTMLHeadingElement>(null);
  // The welcome opens with focus on its primary action; the other steps on their heading.
  useEffect(() => { if (step !== "start") heading.current?.focus(); }, [step]);

  const template = (id: string) => agents.find((t) => t.id === id)!;
  const pick = (id: string): Choice => {
    if (choice[id]) return choice[id];
    const t = template(id);
    const preferred = { model: t.model, provider: t.provider, reasoning: t.reasoning ?? "" };
    if (state.scripted) return preferred;
    return availableChoice(preferred, state.providers, state.models);
  };
  const providerOf = (id: ProviderId) => state.providers.find((p) => p.id === id);
  const team = picked.map(template);
  const blocked = ["orchestrator", ...picked.filter(id => id !== "orchestrator")].filter(id => providerOf(pick(id).provider)?.status !== "ready");
  const engineer = team.find((t) => t.kind === "implementor");
  const fresh = folder?.empty ?? false;
  const solo = !state.runsTeam;
  const start = (f: FolderScan, ids: string[], choose = pick) => {
    dispatch({ type: "create-mission", id: `m-${Date.now().toString(36)}`, name: f.name, repo: f.display, folder: f.path, fresh: f.empty, team: ids.map((t) => ({ ...template(t), ...choose(t) })) });
    onboarded.set(true);
  };

  const open = async (mode: OpenMode) => {
    if (opening) return;
    setOpening(mode);
    setProblem(null);
    const res = await openFolder(mode);
    if (!alive.current) return;
    setOpening(null);
    if (res.ok && solo) return start(res.folder, ["orchestrator"], pick);
    if (res.ok) { setFolder(res.folder); setStep("team"); return; }
    if (res.reason === "no-access") setProblem(`macOS didn't let Shiproom read ${res.path}. Allow it in System Settings → Privacy & Security → Files and Folders, then open it again.`);
    else if (res.reason !== "cancelled") setProblem("That project couldn't be read. Check that it still exists, then open it again.");
  };
  const create = () => { if (folder && engineer) start(folder, ["orchestrator", ...picked.filter((x) => x !== "orchestrator")]); };

  // A new agent starts from a blank profile for its part of the team, with the review-round rule that part
  // follows. A new reviewer defaults to a model from another provider than the engineer's (decision 9).
  const blank = (kind: "implementor" | "reviewer"): AgentDraft => {
    const id = `agent-${Date.now().toString(36)}`;
    if (kind === "implementor") {
      const like = engineer ?? state.templates.find((t) => t.kind === "implementor");
      return { ...blankAgent(kind), id, ...(like ? { model: pick(like.id).model, provider: pick(like.id).provider } : {}) };
    }
    const other = engineer && state.models.find((m) => m.provider !== pick(engineer.id).provider && !providerIssue(providerOf(m.provider as ProviderId)));
    return { ...blankAgent(kind), id, ...(other ? { model: other.id, provider: other.provider as ProviderId } : {}) };
  };
  const isAdded = (id: string) => added.some((t) => t.id === id);
  const editor = !editing ? null : "id" in editing
    ? { base: { ...template(editing.id), ...pick(editing.id) }, isNew: false }
    : { base: editing.draft, isNew: true };
  const saveAgent = (t: AgentDraft & { reasoning: string }, isNew: boolean) => {
    setChoice((c) => ({ ...c, [t.id]: { model: t.model, provider: t.provider, reasoning: t.reasoning } }));
    if (isNew) { setAdded((a) => [...a, t]); setPreset("custom"); setPicked((p) => [...p, t.id]); }
    else if (isAdded(t.id)) setAdded((a) => a.map((x) => (x.id === t.id ? t : x)));
    else setEdits((e) => ({ ...e, [t.id]: t }));
    setEditing(null);
  };
  const removeAgent = (id: string) => { setAdded((a) => a.filter((t) => t.id !== id)); setPicked((p) => p.filter((x) => x !== id)); setEditing(null); };

  // What stops the team from starting, in words, or null when it can.
  const hold = step === "start" ? null
    : !engineer ? "The team needs an agent that makes the changes."
    : blocked.length ? `${count(blocked.length, "agent")} can't run until ${list([...new Set(blocked.map((id) => providerOf(pick(id).provider)?.name ?? pick(id).provider))])} is fixed, or you pick another model.`
    : null;
  const next = () => {
    if (hold) return; // the footer says why
    if (step === "team") setStep("flow");
    else if (step === "flow") create();
  };
  const back = () => setStep(step === "flow" ? "team" : "start");
  // Closing without creating a project puts focus back where it was (the "Add a project" button).
  const opener = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null);
  // Setup can be left only when there is a project to go back to; the very first run has to open a folder.
  const canClose = state.missions.length > 0;
  const close = () => { onboarded.set(true); dispatch({ type: "setup", mode: null }); const el = opener.current; requestAnimationFrame(() => { if (el?.isConnected) el.focus(); }); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Escape steps back, so a stray key never throws away what was typed; it only closes from the first step.
      if (state.sheet || editing) return; // a sheet on top (Add a provider, the agent editor) owns the keyboard
      if (e.key === "Escape") { if (step !== "start") back(); else if (canClose) close(); }
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && step !== "start") { e.preventDefault(); next(); }
      if ((e.metaKey || e.ctrlKey) && e.key === "o" && step === "start") { e.preventDefault(); open("existing"); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="setup" role="dialog" aria-modal="true" aria-labelledby="setup-title">
      <div className="setup-bar">
        {step !== "start" && (
          <ol className="flex list-none items-center gap-2 text-xs" aria-label="Steps">
            {STEPS.map((s, i) => {
              const at = STEPS.findIndex((x) => x.id === step);
              return (
                <li key={s.id} aria-current={s.id === step ? "step" : undefined} className={`flex items-center gap-2 ${i === at ? "text-fg" : i < at ? "text-fg-2" : "text-fg-3"}`}>
                  {i > 0 && <span className="h-px w-5 bg-line-strong" aria-hidden />}
                  {i < at ? <button className="inline-flex items-center gap-1 hover:text-fg" onClick={() => setStep(s.id)}><Check size={12} className="text-ok" />{s.label}</button> : <span>{s.label}</span>}
                </li>
              );
            })}
          </ol>
        )}
        <span className="setup-drag" />
        {canClose && <button className="btn ghost sm icon-btn" aria-label="Close" title="Close (Esc)" onClick={close}><X size={15} /></button>}
      </div>

      <div className="setup-scroll">
        <div key={step} className="setup-step">
          {step === "start" && <Start firstRun={firstRun} solo={solo} opening={opening} problem={problem} onOpen={open} />}
          {step === "team" && folder && <Team heading={heading} folder={folder} opening={opening} problem={problem} onChangeFolder={() => open(fresh ? "new" : "existing")} preset={preset} agents={agents} picked={picked} pick={pick}
            onEdit={(id) => setEditing({ id })} onAdd={(kind) => setEditing({ draft: blank(kind) })}
            onPreset={(id) => { setPreset(id); setPicked(presets.find((p) => p.id === id)!.ids); }}
            onToggle={(id) => { if (id === "orchestrator") return; setPreset("custom"); setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); }}
            onChoice={(id, v) => setChoice((c) => ({ ...c, [id]: v }))} />}
          {step === "flow" && <Flow heading={heading} team={team} onBack={back} />}
        </div>
      </div>

      {step === "start" ? (
        <footer className="shrink-0 px-6 pb-4 pt-2 text-center text-xs leading-relaxed text-fg-3">
          Shiproom uses your own sign-in and never stores passwords or API keys.
        </footer>
      ) : (
        <div className="setup-foot">
          <button className="btn ghost" onClick={back}><ArrowLeft size={13} /> Back</button>
          <span className="grow text-right text-xs text-warn" role="status">{hold}</span>
          <button className="btn primary" onClick={next} aria-disabled={!!hold} style={hold ? { opacity: 0.5 } : undefined} title="⌘↵">
            {step === "flow" ? "Start" : <>Continue <ArrowRight size={13} /></>}
          </button>
        </div>
      )}
      {editor && (
        <AgentEditorSheet key={editor.base.id} setup={{
          ...editor,
          builder: engineer && { id: engineer.id, title: engineer.title, provider: pick(engineer.id).provider },
          onSave: (t) => saveAgent(t, editor.isNew),
          onRemove: !editor.isNew && isAdded(editor.base.id) ? () => removeAgent(editor.base.id) : undefined,
          onClose: () => setEditing(null),
        }} />
      )}
    </div>
  );
}

// ---------- 1. Welcome: open a folder; the CLIs already on this Mac ----------

function Start({ firstRun, solo, opening, problem, onOpen }: { firstRun: boolean; solo: boolean; opening: OpenMode | null; problem: string | null; onOpen: (m: OpenMode) => void }) {
  const { state, dispatch } = useStore();
  const [newCustomer, setNewCustomer] = useState(false);
  useEffect(() => {
    let mounted = true;
    if (firstRun) window.shiproom?.billing?.("status").then(result => { if (mounted) setNewCustomer(result.status === "none"); }).catch(() => {});
    return () => { mounted = false; };
  }, [firstRun]);
  return (
    <div className={firstRun ? "welcome-studio" : "mx-auto w-full max-w-[490px] self-center pb-[5vh]"}>
      <div>
        <div>
          <header className="flex items-center gap-3">
            <img src="./shiproom.svg" width={40} height={40} className="shrink-0" alt="" />
            <h1 id="setup-title" className="m-0 text-[28px] font-semibold leading-tight tracking-tight text-fg">
              {firstRun ? "Welcome to Shiproom" : "Open a project"}
            </h1>
          </header>
          {firstRun && <p className="mt-3 text-sm font-medium text-fg">Ship with Confidence</p>}
          <p className="mb-8 mt-3 text-[15px] leading-6 text-fg-2">
            {solo ? "Choose a project folder and tell your Project Lead what you want to build." : "Choose a project folder, then pick the agents that will build and review your changes."}
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <button className="btn primary" autoFocus disabled={!!opening} onClick={() => onOpen("existing")}><FolderOpen size={16}/>{opening === "existing" ? "Opening…" : newCustomer ? "Start for free" : "Open project folder"}</button>
            {!solo && <button className="text-sm text-fg-2 hover:text-fg" disabled={!!opening} onClick={() => onOpen("new")}>{opening === "new" ? "Opening…" : "Create a new project"}</button>}
          </div>
          {firstRun && window.shiproom?.openSample && <p className="mt-4 text-sm text-fg-2"><button className="underline" onClick={() => { void window.shiproom?.openSample?.().catch(() => dispatch({ type: "toast", text: "The sample project could not be opened.", kind: "error" })); }}>Explore a sample project</button> · No sign-in. Uses example tasks and reviews.</p>}
          {problem && <p className="mb-0 mt-3 flex items-start gap-2 text-[13px] leading-[21px] text-risk" role="alert"><TriangleAlert size={14} className="mt-[3px] shrink-0" />{problem}</p>}
          {!hasSystemDialog() && <p className="mb-0 mt-3 text-xs text-fg-3">Browser preview: a sample project stands in for the system dialog.</p>}
        </div>

        <section className="mt-10" aria-labelledby="coding-providers-title">
          <h2 id="coding-providers-title" className="m-0 py-4 text-sm font-normal text-fg-2">Coding providers</h2>
          {!state.providers.length && <p role="status" className="px-5 text-sm text-fg-2">Checking installed providers…</p>}
          <ul className="list-none px-5">
            {state.providers.map((p) => (
              <li key={p.cli} className="flex items-center gap-3 border-b border-line py-3.5 last:border-0">
                <ProviderMark id={p.id} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] leading-[22px] text-fg">{p.name}</span>
                  <span className="block truncate text-xs text-fg-3"><span className="font-mono">{[p.cli, p.version].filter(Boolean).join(" ")}</span> · {providerIssue(p) ? <span className="text-warn">{providerIssue(p)!.text.replace(/^.*? (needs|isn't)/, "$1")}</span> : [providerIdentity(p), p.account, p.plan && `${p.plan} plan`].filter(Boolean).join(" · ")}</span>
                  <ProviderSteps p={p} className="mt-2" />
                </span>
                <span className="inline-flex shrink-0 items-center gap-2 text-[13px]">
                  {providerIssue(p) ? <ProviderFix p={p} compact /> : <span className="inline-flex items-center gap-1.5 text-ok"><Check size={14} /> Ready</span>}
                </span>
              </li>
            ))}
          </ul>
          {!window.shiproom?.storeEdition && <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-5 py-3.5">
            <button className="btn sm" onClick={() => dispatch({ type: "sheet", sheet: { kind: "add-cli" } })}><Plus size={13} /> Add a provider</button>
          </div>}
        </section>
      </div>
      {firstRun && <TeamRoom />}
    </div>
  );
}

// ---------- 2. Team: the folder you opened, who makes the changes and who reviews them ----------

function Fact({ icon, children, note }: { icon: ReactNode; children: ReactNode; note?: ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 py-1 text-[13px] leading-[20px]">
      <span className="mt-[2px] shrink-0 text-fg-3">{icon}</span>
      <span className="min-w-0"><span className="text-fg">{children}</span>{note && <span className="block text-xs leading-[19px] text-fg-3">{note}</span>}</span>
    </li>
  );
}

// What Shiproom can read from the folder before any agent runs. Facts only; the Project Lead reads the code itself.
function RepositoryFacts({ folder: f }: { folder: FolderScan }) {
  const g = f.git;
  const known = !!g && (g.branch !== null || g.detached || g.commits !== null || g.files !== null);
  return (
    <ul className="m-0 min-w-0 list-none p-0">
      {g ? (
        <Fact icon={<GitBranch size={14} />} note={known
          ? "Agents work on their own branches in separate worktrees, so your working copy and main branch are not touched."
          : "Git didn't answer for this project, so its branch and history aren't shown. Agents need git for their branches and worktrees."}>
          {g.commits === 0 ? "Git repository with no commits yet" : (
            <>
              {g.branch ? <>On <span className="font-mono text-[12.5px]">{g.branch}</span></> : g.detached ? "On a detached commit" : "Git repository"}
              {g.commits !== null && ` · ${count(g.commits, "commit")}`}
              {g.files !== null && ` · ${count(g.files, "tracked file")}`}
            </>
          )}
        </Fact>
      ) : (
        <Fact icon={<GitBranch size={14} />} note="Shiproom sets up Git after you approve the first piece of work.">
          {f.empty ? "Empty project" : `${count(f.items, "item")}, not a git repository yet`}
        </Fact>
      )}
    </ul>
  );
}

function FolderDetails({ folder: f }: { folder: FolderScan }) {
  if (!f.stack.length && !f.agentFiles.length && !f.shiproom) return null;
  return (
    <ul className="m-0 list-none border-b border-line py-1.5">
      {f.stack.length > 0 && <Fact icon={<Layers size={14} />} note={`From ${list(f.manifests)}${f.ci ? " · CI workflows in .github" : ""}`}>{f.stack.join(" · ")}</Fact>}
      {f.agentFiles.length > 0 && <Fact icon={<FileText size={14} />} note="Your providers can read their own project instructions. Shiproom stores its agent profiles in the project history on this computer.">{list(f.agentFiles)} found</Fact>}
      {f.shiproom && <Fact icon={<Workflow size={14} />}>This folder contains a .shiproom directory</Fact>}
    </ul>
  );
}


// Rough share of a plan window each kind of role uses per hour of active work. An estimate only; in the real
// app the Project Lead works it out from the plan and each CLI's reported usage.
const RATE: Record<string, number> = { implementor: 0.07, lead: 0.02, reviewer: 0.025, orchestrator: 0.015 };

// The three parts every team has, in the order work passes through them. Each is named for who is in it,
// and says in one line what that part does.
const GROUPS: { id: "talk" | "build" | "review"; title: string; about: (access: string | null) => string; has: (t: AgentTemplate) => boolean }[] = [
  { id: "talk", title: "Project Lead", about: () => "The one agent you talk to. It turns what you ask into work and brings you the decisions.", has: (t) => t.kind === "orchestrator" },
  { id: "build", title: "Engineers", about: (a) => `Make the changes${a === "edits its own worktree" ? ", each in its own worktree" : ""}.`, has: (t) => t.kind === "implementor" },
  { id: "review", title: "Reviewers", about: (a) => `Check every change before it merges${a === "read-only" ? ". They read, they never edit" : ""}.`, has: (t) => t.kind === "reviewer" || t.kind === "lead" },
];

function Team({ heading, folder, opening, problem, onChangeFolder, preset, agents, picked, pick, onPreset, onToggle, onChoice, onEdit, onAdd }: {
  heading: RefObject<HTMLHeadingElement | null>; folder: FolderScan; opening: OpenMode | null; problem: string | null; onChangeFolder: () => void;
  preset: string; agents: AgentDraft[]; picked: string[]; pick: (id: string) => Choice;
  onPreset: (id: string) => void; onToggle: (id: string) => void; onChoice: (id: string, v: Choice) => void;
  onEdit: (id: string) => void; onAdd: (kind: "implementor" | "reviewer") => void;
}) {
  const { state, dispatch } = useStore();
  const providerOf = (id: ProviderId) => state.providers.find((p) => p.id === id);
  const on = agents.filter((t) => picked.includes(t.id));
  const engineer = on.find((t) => t.kind === "implementor");
  // Decision 9: a reviewer on the engineer's provider shares its blind spots.
  const shared = engineer ? on.filter((t) => (t.kind === "reviewer" || t.kind === "lead") && pick(t.id).provider === pick(engineer.id).provider) : [];
  // With at least one reviewer on another provider there is still an independent view, so it's a note, not a warning.
  const independent = on.some((t) => (t.kind === "reviewer" || t.kind === "lead") && !shared.includes(t));
  const hours = state.providers.slice(0, 3).map((p) => {
    const rate = on.filter((t) => pick(t.id).provider === p.id).reduce((a, t) => a + (RATE[t.kind] ?? 0.02), 0);
    return { p, hours: rate && p.usage !== null ? (1 - p.usage) / rate : Infinity };
  }).filter((r) => r.hours !== Infinity);
  const heavy = hours.some((r) => r.hours < 6);
  // Name, role, what it is responsible for, when it runs, its rules and its checklist are all the owner's to change.
  const edit = (t: AgentDraft) => (
    <button className="btn ghost sm icon-btn shrink-0" aria-label={`Edit ${t.title}: name, role, rules and checklist`} title="Edit name, role, when it runs, rules and checklist" onClick={() => onEdit(t.id)}><Pencil size={13} /></button>
  );
  const duties = (t: AgentDraft) => [t.trigger, t.checks.length && count(t.checks.length, "check"), t.rules.length && count(t.rules.length, "rule")].filter(Boolean).join(" · ");
  const access = (t: AgentTemplate) => { const a = accessOf(t.kind); return a === "worktree" ? "edits its own worktree" : a === "talk" ? null : "read-only"; };
  // One part of the team: its name, what it does, how many are picked, then the agents. In a column there is
  // no room beside the name, so the description wraps and a provider problem gets its own line.
  const group = (g: (typeof GROUPS)[number], column = false) => {
    const members = agents.filter(g.has);
    const chosen = members.filter((t) => picked.includes(t.id)).length;
    // What every agent in the part may do is said once, on the part; a row says it only where agents differ.
    const common = members.length > 1 && members.every((t) => access(t) === access(members[0])) ? access(members[0]) : null;
    const empty = g.id === "build" && !engineer;
    // The Project Lead is on every team and there is one of it, so it is one line: nothing to pick, only its model.
    if (g.id === "talk" && members.length === 1) {
      const t = members[0], v = pick(t.id), issue = providerIssue(providerOf(v.provider));
      return (
        <section key={g.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-surface px-4 py-3" aria-labelledby={`team-${g.id}`}>
          <RoleAvatar role={{ id: t.id, kind: t.kind }} bare />
          <div className="min-w-0 flex-1 basis-[280px]">
            <h3 id={`team-${g.id}`} className="m-0 text-[14px] font-semibold leading-5 text-fg">{t.title}{t.name && <span className="font-normal text-fg-2"> {t.name}</span>}<span className="text-xs font-normal text-fg-3"> · on every team</span></h3>
            <p className="m-0 mt-0.5 text-xs leading-[19px] text-fg-2">{g.about(null)}</p>
          </div>
          {issue && <span className="inline-flex shrink-0 items-center gap-2 text-2xs text-warn">{issue.text.replace(/^.*? (needs|isn't)/, "$1")}<ProviderFix p={providerOf(v.provider)!} compact /></span>}
          <span className="shrink-0"><ModelSwitch role={{ title: t.title, ...v }} compact onChange={(nv) => onChoice(t.id, nv)} /></span>
          {edit(t)}
        </section>
      );
    }
    return (
      <section key={g.id} className="min-w-0 overflow-hidden rounded-xl border border-line bg-surface" aria-labelledby={`team-${g.id}`}>
        <header className="flex items-start gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0 flex-1">
            <h3 id={`team-${g.id}`} className="m-0 text-[14px] font-semibold leading-5 text-fg">{g.title}</h3>
            <p className="m-0 mt-0.5 text-xs leading-[19px] text-fg-2">{g.about(common)}</p>
          </div>
          {g.id !== "talk" && <span className={`shrink-0 pt-0.5 text-xs tabular-nums ${empty ? "text-warn" : "text-fg-3"}`}>{empty ? "Pick at least one" : `${chosen} of ${members.length}`}</span>}
        </header>
        <div className="p-1.5">
          {members.map((t) => {
            const isOn = picked.includes(t.id);
            const v = pick(t.id);
            const issue = isOn ? providerIssue(providerOf(v.provider)) : null;
            const fixed = t.id === "orchestrator";
            const problem = issue && <span className="inline-flex shrink-0 items-center gap-2 text-2xs text-warn">{issue.text.replace(/^.*? (needs|isn't)/, "$1")}<ProviderFix p={providerOf(v.provider)!} compact /></span>;
            return (
              <div key={t.id} className={`rounded-lg px-2.5 py-2.5 hover:bg-surface-2 ${isOn ? "" : "opacity-55 hover:opacity-80"}`}>
                <div className={`flex gap-3 ${column ? "items-start" : "items-center"}`}>
                  <button className={`pick-box ${column ? "mt-[2px]" : ""} ${isOn ? "!border-accent !bg-accent" : ""}`} role="checkbox" aria-checked={isOn} aria-label={`Include ${t.title}`} disabled={fixed} title={fixed ? "Every team has a Project Lead: it's who you talk to" : undefined} onClick={() => onToggle(t.id)}>{isOn && <Check size={10} />}</button>
                  <RoleAvatar role={{ id: t.id, kind: t.kind }} bare />
                  <div className="min-w-0 flex-1">
                    <button className="block w-full text-left" tabIndex={-1} disabled={fixed} onClick={() => onToggle(t.id)}>
                      <span className="block truncate text-[13px] font-medium leading-[21px] text-fg">{t.title}{t.name && <span className="font-normal text-fg-2"> {t.name}</span>}{!common && access(t) && <span className="text-2xs font-normal text-fg-3"> · {access(t)}</span>}</span>
                    </button>
                  </div>
                  {!column && problem}
                  <span className="shrink-0" inert={!isOn}><ModelSwitch role={{ title: t.title, ...v }} compact onChange={(nv) => onChoice(t.id, nv)} /></span>
                  {edit(t)}
                </div>
                <div className="break-words">
                  {t.summary && <button className="mt-0.5 block w-full text-left text-xs leading-[19px] text-fg-3" tabIndex={-1} disabled={fixed} onClick={() => onToggle(t.id)}>{t.summary}</button>}
                  <div className="mt-1 text-2xs text-fg-3">{duties(t)}</div>
                </div>
                {column && problem && <div className="mt-1.5">{problem}</div>}
              </div>
            );
          })}
          {g.id !== "talk" && (
            <button className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px] text-fg-2 hover:bg-surface-2 hover:text-fg" onClick={() => onAdd(g.id === "build" ? "implementor" : "reviewer")}>
              <Plus size={15} className="shrink-0 text-fg-3" /> {g.id === "build" ? "Add an engineer" : "Add a reviewer"}
            </button>
          )}
        </div>
      </section>
    );
  };
  return (
    <div className="@container mx-auto w-full max-w-[1160px]">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1 border-b border-line pb-2">
        <div className="flex min-w-0 items-center gap-3">
          <FolderGit2 size={20} className="shrink-0 text-accent" />
          <div className="min-w-0">
            <h1 id="setup-title" ref={heading} tabIndex={-1} title={folder.name} className="m-0 truncate text-[17px] font-semibold leading-6 tracking-[-0.01em] text-fg outline-none">{folder.name}</h1>
            <div title={folder.display} className="selectable truncate font-mono text-[12.5px] text-fg-3">{folder.display}</div>
          </div>
        </div>
        <div className="col-span-2 row-start-2"><RepositoryFacts folder={folder} /></div>
        <button className="btn sm col-start-2 row-start-1" onClick={onChangeFolder} disabled={!!opening}>{opening ? <><Star /> Opening…</> : "Change project"}</button>
      </header>
      {problem && <p className="mt-2 flex items-start gap-2 text-xs leading-[19px] text-risk" role="alert"><TriangleAlert size={13} className="mt-0.5 shrink-0" />{problem}</p>}
      <FolderDetails folder={folder} />

      <div className="mt-6 flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-[16px] font-semibold leading-6 tracking-[-0.01em] text-fg">Choose the team</h2>
          <p className="m-0 mt-1 text-[13px] leading-[21px] text-fg-2">Who writes the code and who checks it. {count(picked.length, "agent")} picked; you can change any of them later on the Team tab.</p>
        </div>
        <button className="btn sm" onClick={() => dispatch({ type: "sheet", sheet: { kind: "add-cli" } })}><Plus size={14} /> Install a provider</button>
        <Segmented value={preset} onChange={onPreset} options={presets.map((x) => ({ id: x.id, label: x.name, icon: x.icon }))} />
      </div>
      <div className="mt-4 grid gap-4">
        {group(GROUPS[0])}
        {/* Who writes and who checks sit next to each other, so the team reads as one picture; stacked when the window is narrow. */}
        <div className="grid grid-cols-1 gap-4 @[820px]:grid-cols-2">
          {GROUPS.slice(1).map((g) => group(g, true))}
        </div>
      </div>
      {(shared.length > 0 && engineer || hours.length > 0) && (
        <div className="mt-6 grid gap-2">
          {shared.length > 0 && engineer && (
            <p className={`m-0 flex items-start gap-2 text-xs leading-[19px] ${independent ? "text-fg-2" : "text-warn"}`}>
              {independent ? <Info size={13} className="mt-0.5 shrink-0 text-[#806823] dark:text-[#ebdca8]" /> : <TriangleAlert size={13} className="mt-0.5 shrink-0" />}
              <span>{list(shared.map((t) => t.title))} {shared.length === 1 ? "runs" : "run"} on {providerOf(pick(engineer.id).provider)?.name}, like the {engineer.title}. Models from the same provider may share blind spots, such as overlooking the same edge case. Consider a reviewer from another provider.</span>
            </p>
          )}
          {hours.length > 0 && (
            <p className="m-0 flex items-start gap-2 text-xs leading-[19px] text-fg-2">
              <CircleGauge size={13} className={`mt-0.5 shrink-0 ${heavy ? "text-warn" : "text-fg-3"}`} />
              <span>
                Active work this team gets before each plan's window resets (estimate):{" "}
                {hours.map((r, i) => <span key={r.p.id}>{i > 0 && " · "}<span className={r.hours < 6 ? "text-warn" : "text-fg"}>{r.p.name.replace(/ (CLI|Code)$/, "")} {r.p.plan} ~{Math.max(1, Math.round(r.hours))} h</span></span>)}. More agents use a plan faster.
              </span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- 3. How they work: shown, not explained ----------

function Flow({ heading, team, onBack }: { heading: RefObject<HTMLHeadingElement | null>; team: AgentTemplate[]; onBack: () => void }) {
  const engineer = team.find((t) => t.kind === "implementor");
  const coordinator = team.find((t) => t.kind === "orchestrator")!;
  const reviewers = team.filter((t) => t.kind === "reviewer" || t.kind === "lead");
  if (!engineer) return <p className="mx-auto max-w-[640px] text-[14px] text-warn">The team needs an agent that makes the changes. Go back and add one.</p>;
  return (
    // The lanes share out whatever height the window has left, so the whole step is on screen at once (see .flow-fit).
    <div className="flow-fit @container mx-auto w-full max-w-[1160px]" style={{ "--lanes": reviewers.length + 4, "--fixed": reviewers.length ? "536px" : "590px" } as CSSProperties}>
      <h1 id="setup-title" ref={heading} tabIndex={-1} className="flow-title m-0 mb-3 outline-none">How this team works</h1>
      {!reviewers.length && (
        <div className="mb-3 flex items-center gap-x-3 rounded-[10px] border border-warn/40 bg-warn-soft px-4 py-2" role="status">
          <TriangleAlert size={15} className="shrink-0 text-warn" />
          <p className="m-0 min-w-0 flex-1 truncate text-[13px] leading-[20px] text-fg"><span className="font-medium">No one on this team reviews the {engineer.title}'s work.</span> Its changes merge when the tests pass, with no independent check.</p>
          <button className="btn sm" onClick={onBack}>Add a reviewer</button>
        </div>
      )}
      <TeamSimulation lead={coordinator} engineer={engineer} reviewers={reviewers} />
      <h2 id="cost-title" className="flow-title m-0 mb-2.5 mt-8">What an unseen choice costs</h2>
      <ReworkLoop />
    </div>
  );
}
