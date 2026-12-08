import type { ProviderId } from "@shiproom/domain";
import { useState } from "react";
import { ChevronLeft, FileText, ListChecks, Lock, PenLine, ScrollText } from "lucide-react";
import { accessOf, type AgentTemplate } from "@shiproom/domain";
import { triggers } from "@shiproom/role-packs";
import type { Role } from "@shiproom/protocol";
import { useModels } from "../parts/models";
import { useStore } from "../state/store";
import { Sheet, ListEditor } from "@shiproom/design";
import { RoleAvatar } from "../parts/identity";

type Draft = { reasoning?: string } & Pick<AgentTemplate, "name" | "title" | "focus" | "provider" | "model" | "trigger" | "rules" | "checks" | "kind">;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "agent";

// While a project is being set up its agents don't exist yet: the editor works on a draft and hands it back.
export type AgentDraft = AgentTemplate & { reasoning?: string };
export interface SetupAgent {
  base: AgentDraft;
  isNew: boolean;
  builder?: { id: string; title: string; provider: ProviderId }; // the agent whose work a reviewer checks
  onSave: (t: AgentDraft & { reasoning: string }) => void;
  onRemove?: () => void;
  onClose: () => void;
}

export function AgentEditorSheet({ roleId, template, setup }: { roleId?: string; template?: AgentTemplate; setup?: SetupAgent }) {
  const { mission, dispatch, toast } = useStore();
  const { models, modelName, vendors, modelOf, reasoningFor } = useModels();
  const existing = !setup && roleId ? mission.team.find((r) => r.id === roleId) : undefined;
  const base: Draft = setup?.base ?? existing ?? template!;
  const [d, setD] = useState<Draft>({ ...base, rules: [...base.rules], checks: [...base.checks] });
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const close = setup?.onClose ?? (() => dispatch({ type: "sheet", sheet: null }));
  const isNew = setup ? setup.isNew : !existing;
  const crossVendor = d.kind === "reviewer" || d.kind === "lead";
  const builder = setup ? setup.builder : mission.team.find((r) => r.kind === "implementor");
  const sameAsBuilder = crossVendor && builder && builder.provider === d.provider && builder.id !== (setup ? setup.base.id : roleId);
  const what = d.kind === "implementor" ? "engineer" : d.kind === "orchestrator" ? "project lead" : "reviewer";
  const access = accessOf(d.kind);

  const save = () => {
    if (!d.title.trim()) { toast("Give the agent a role first.", "warning"); return; }
    if (setup) {
      // The one-line description on the team list follows what the agent is responsible for once that is edited.
      const summary = isNew || d.focus.trim() !== setup.base.focus.trim() ? d.focus.trim() : setup.base.summary;
      return setup.onSave({ ...setup.base, ...d, authority: access, title: d.title.trim(), name: d.name.trim(), summary, reasoning: reasoningFor(d.model, d.reasoning) });
    }
    const role: Role | null = existing
      ? { ...existing, ...d }
      : null;
    if (role) dispatch({ type: "upsert-role", role });
    else dispatch({ type: "add-role", template: { ...(template as AgentTemplate), ...d, authority: access, id: template?.id === "custom" ? slug(d.title) : template!.id, summary: d.focus, group: template?.group ?? "Review" } });
    close();
    toast(isNew ? `${d.title} joined the team. Its rules are saved in the project history.` : `${d.title} updated. The agent reads the new rules on its next turn.`, "team");
  };

  return (
    <Sheet
      width={760}
      onClose={close}
      title={
        <span className="row" style={{ gap: 10 }}>
          {isNew && !setup && <button className="btn ghost sm icon-btn" aria-label="Back to the library" onClick={() => dispatch({ type: "sheet", sheet: { kind: "add-agent" } })}><ChevronLeft size={15} /></button>}
          <RoleAvatar role={{ id: setup?.base.id ?? existing?.templateId ?? template?.id ?? "custom", kind: d.kind, name: d.name || undefined }} />
          {setup ? (isNew ? `New ${what}` : setup.base.title) : isNew ? (template?.id === "custom" ? `New ${what}` : `Add ${template?.title}`) : existing!.title}
        </span>
      }
      subtitle={setup ? "For this project only. The agent library in Settings stays as it is." : undefined}
      footer={
        <>
          {setup?.onRemove && <button className="btn danger" onClick={setup.onRemove}>Remove</button>}
          {!setup && !isNew && existing!.kind !== "orchestrator" && (
            <button className="btn danger" onClick={() => { dispatch({ type: "remove-role", roleId: existing!.id }); close(); toast(`${existing!.title} removed from the team.`, "remove"); }}>Remove from team</button>
          )}
          <span className="faint grow row" style={{ fontSize: 12.5, gap: 5 }}><FileText size={12} /> Project agent profile</span>
          <button className="btn" onClick={close}>Cancel</button>
          <button className="btn primary" onClick={save}>{isNew ? "Add to team" : "Save"}</button>
        </>
      }
    >
      <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
        <div className="field" style={{ width: 176 }}>
          <label htmlFor="ae-name">Your name for it <span className="faint" style={{ fontWeight: 400 }}>· optional</span></label>
          <input id="ae-name" className="input" style={{ width: "100%" }} value={d.name} placeholder="Any name you like" autoFocus={!setup && isNew && template?.id !== "custom"} onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div className="field grow">
          <label htmlFor="ae-title">Role</label>
          <input id="ae-title" className="input" style={{ width: "100%" }} value={d.title} placeholder={d.kind === "implementor" ? "e.g. Mobile Engineer" : "e.g. Localization Specialist"} onChange={(e) => set({ title: e.target.value })} autoFocus={setup ? isNew : template?.id === "custom"} />
        </div>
        <div className="field" style={{ width: 190 }}>
          <label htmlFor="ae-model">Model</label>
          <select id="ae-model" className="select model-name" style={{ width: "100%" }} value={d.model}
            onChange={(e) => { const m = models.find((x) => x.id === e.target.value)!; set({ model: m.id, provider: m.provider as ProviderId, reasoning: reasoningFor(m.id, d.reasoning) }); }}>
            {vendors.map((p) => (
              <optgroup key={p.id} label={`${p.name} · ${p.plan}`}>
                {models.filter((m) => m.provider === p.id).map((m) => <option key={m.id} value={m.id}>{modelName(m.id, m.provider)}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="field" style={{ width: 130 }}>
          <label htmlFor="ae-reasoning">Reasoning</label>
          <select id="ae-reasoning" className="select" style={{ width: "100%" }} value={reasoningFor(d.model, d.reasoning)} onChange={(e) => set({ reasoning: e.target.value })}>
            {(modelOf(d.model)?.reasoning ?? []).map((r) => <option key={r} value={r}>{r}{r === modelOf(d.model)?.defaultReasoning ? " (default)" : ""}</option>)}
          </select>
        </div>
      </div>
      {sameAsBuilder && <div className="-mt-2 text-xs text-warn">This reviewer uses the same provider as the {builder!.title}. Models from the same provider may share blind spots, such as overlooking the same edge case. Consider a reviewer from another provider.</div>}

      <div className="field">
        <label htmlFor="ae-focus">What it's responsible for</label>
        <input id="ae-focus" className="input" style={{ width: "100%" }} value={d.focus} placeholder="One sentence the agent and you will both read" onChange={(e) => set({ focus: e.target.value })} />
      </div>

      <div className="row" style={{ gap: 12 }}>
        <div className="field grow">
          <label htmlFor="ae-trigger">When it runs</label>
          <select id="ae-trigger" className="select" style={{ width: "100%" }} value={d.trigger} onChange={(e) => set({ trigger: e.target.value })}>
            {triggers.map((t) => <option key={t}>{t}</option>)}
          </select>
        </div>
        <div className="field">
          <label>It can</label>
          {/* Fixed by the agent's part of the team, so it is stated and never offered as a choice. */}
          <span className="row text-fg-2" style={{ fontSize: 13, lineHeight: "28px", gap: 6 }}>
            {access === "worktree" ? <PenLine size={12} className="text-fg-3" /> : <Lock size={12} className="text-fg-3" />}
            {access === "talk" ? "Talk with you. It never changes code" : access === "worktree" ? "Edit code, in its own worktree" : "Read and review. It never changes code"}
          </span>
        </div>
      </div>

      <div className="field">
        <label className="row" style={{ gap: 6 }}><ScrollText size={13} /> Rules <span className="faint" style={{ fontWeight: 400 }}>· how it must work</span></label>
        <ListEditor items={d.rules} onChange={(rules) => set({ rules })} placeholder="Add a rule, e.g. Never merge without a passing test" addLabel="Add rule" numbered />
      </div>
      <div className="field">
        <label className="row" style={{ gap: 6 }}><ListChecks size={13} /> Checklist <span className="faint" style={{ fontWeight: 400 }}>· what it verifies on every review</span></label>
        <ListEditor items={d.checks} onChange={(checks) => set({ checks })} placeholder="Add a check, e.g. Works offline" addLabel="Add check" />
      </div>
    </Sheet>
  );
}

// Same editor, for the library's templates (Settings → Agent library).
export function TemplateEditorSheet({ template, isNew }: { template: AgentTemplate; isNew: boolean }) {
  const { dispatch, toast } = useStore();
  const { models, modelName } = useModels();
  const [t, setT] = useState<AgentTemplate>(structuredClone(template));
  const set = (p: Partial<AgentTemplate>) => setT((x) => ({ ...x, ...p }));
  const close = () => dispatch({ type: "sheet", sheet: null });
  return (
    <Sheet width={760} onClose={close} title={isNew ? "New template" : `${template.title} template`}
      footer={<>
        {!isNew && <button className="btn danger" onClick={() => { dispatch({ type: "remove-template", id: t.id }); close(); toast(`${t.title} removed from the library.`, "remove"); }}>Delete template</button>}
        <span className="grow" />
        <button className="btn" onClick={close}>Cancel</button>
        <button className="btn primary" onClick={() => { if (!t.title.trim()) return toast("Give the template a title.", "warning"); dispatch({ type: "upsert-template", template: { ...t, id: isNew ? slug(t.title) + "-" + Date.now().toString(36) : t.id, summary: t.summary || t.focus } }); close(); toast("Library updated.", "success"); }}>Save template</button>
      </>}>
      <div className="row" style={{ gap: 12 }}>
        <div className="field grow"><label>Title</label><input className="input" style={{ width: "100%" }} value={t.title} onChange={(e) => set({ title: e.target.value })} /></div>
        <div className="field" style={{ width: 180 }}><label>Group</label>
          <select className="select" style={{ width: "100%" }} value={t.group} onChange={(e) => set({ group: e.target.value as AgentTemplate["group"] })}>
            {["Leadership", "Build", "Review", "Quality", "Operations"].map((g) => <option key={g}>{g}</option>)}
          </select>
        </div>
        <div className="field" style={{ width: 200 }}><label>Default model</label>
          <select className="select model-name" style={{ width: "100%" }} value={t.model} onChange={(e) => { const m = models.find((x) => x.id === e.target.value)!; set({ model: m.id, provider: m.provider }); }}>
            {models.map((m) => <option key={m.id} value={m.id}>{modelName(m.id, m.provider)}</option>)}
          </select>
        </div>
      </div>
      <div className="field"><label>Responsible for</label><input className="input" style={{ width: "100%" }} value={t.focus} onChange={(e) => set({ focus: e.target.value })} /></div>
      <div className="field"><label>Rules</label><ListEditor items={t.rules} onChange={(rules) => set({ rules })} placeholder="Add a rule" addLabel="Add rule" numbered /></div>
      <div className="field"><label>Checklist</label><ListEditor items={t.checks} onChange={(checks) => set({ checks })} placeholder="Add a check" addLabel="Add check" /></div>
    </Sheet>
  );
}
