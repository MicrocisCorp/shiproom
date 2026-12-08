// Quick switch for an agent's model and reasoning, like the model picker in Claude Code and Codex.
// Changes apply immediately and are the same setting as in the agent's profile.
import type { ProviderId } from "@shiproom/domain";
import { ChevronDown, Zap } from "lucide-react";
import { providerIssue, type Role, type TeamSpeed } from "@shiproom/protocol";
import { useStore } from "../state/store";
import { useModels } from "./models";

type Pick3 = { title: string; model: string; provider: ProviderId; reasoning?: string };

// Bound to a team member (saves to the team), or controlled with onChange (e.g. while creating a project).
export function ModelSwitch({ role, compact, onChange, composer }: { role: Pick3 & Partial<Role>; compact?: boolean; composer?: boolean; onChange?: (v: { model: string; provider: ProviderId; reasoning: string }) => void }) {
  const { state, dispatch, toast } = useStore();
  const { models, vendors, modelName, modelOf, reasoningFor } = useModels();
  const level = reasoningFor(role.model, role.reasoning);
  const label = (value: string) => composer && value.toLowerCase() === "cli default" ? "Default" : value;
  const apply = (v: { model: string; provider: ProviderId; reasoning: string }, msg: string, kind: "model" | "reasoning") => {
    if (onChange) return onChange(v);
    dispatch({ type: "upsert-role", role: { ...(role as Role), ...v } });
    toast(msg, kind);
  };
  const setModel = (id: string) => {
    const m = modelOf(id)!;
    const r = reasoningFor(m.id, role.reasoning);
    apply({ model: m.id, provider: m.provider as ProviderId, reasoning: r }, `${role.title} now uses ${modelName(m.id, m.provider)} · ${r.toLowerCase()} reasoning.`, "model");
  };
  const setLevel = (r: string) => apply({ model: role.model, provider: role.provider, reasoning: r }, `${role.title}: ${r.toLowerCase()} reasoning.`, "reasoning");
  const speed = state.teamSpeed ?? "provider";
  const supportsFast = modelOf(role.model)?.supportsFastMode;
  const fast = speed === "fast" && (composer || supportsFast === true);
  const speedLabel = speed === "provider" ? "Provider default" : speed === "standard" ? "Standard" : "Fast on supported models";
  const indicatorLabel = speed === "fast" && supportsFast === "session"
    ? "Fast requested when available in this session"
    : speed === "fast" && !supportsFast ? "Fast unavailable for this model" : speedLabel;
  const bolt = <Zap aria-hidden="true" size={15} fill={fast ? "currentColor" : "none"} />;
  return (
    <span className={`inline-flex items-center gap-1 ${compact ? "text-2xs" : "text-xs"} text-fg-2`} onClick={(e) => e.stopPropagation()}>
      {composer && !state.scripted ? <label className="quick-select model-speed" title={`Team speed across all projects · ${speedLabel}. Fast may use more credits.`}>
        <select aria-label="Team speed across all projects" value={speed}
          onChange={e => {
            const next = e.target.value as TeamSpeed;
            dispatch({ type: "team-speed", speed: next });
            toast({ fast: "Fast requested on supported models", standard: "Team speed set to standard", provider: "Using provider speed defaults" }[next], "speed");
          }}>
          <option value="provider">Default</option>
          <option value="standard">Standard</option>
          <option value="fast">Fast</option>
        </select>
        {bolt}
      </label> : <span className="model-speed" role="img" aria-label={indicatorLabel} title={indicatorLabel}>{bolt}</span>}
      <label className="quick-select" title="Change model">
        <select className="model-name" aria-label={`${role.title} model`} value={role.model} onChange={(e) => setModel(e.target.value)}>
          {vendors.map((p) => (
            <optgroup key={p.id} label={providerIssue(p)?.text ?? p.name}>
              {models.filter((m) => m.provider === p.id).map((m) => <option key={m.id} value={m.id}>{modelName(m.id, m.provider)}</option>)}
            </optgroup>
          ))}
        </select>
        <span className="model-name">{modelName(role.model, role.provider)}</span><ChevronDown size={11} />
      </label>
      <label className="quick-select text-fg-3" title={`Reasoning: ${label(level)}`}>
        <select aria-label={`${role.title} reasoning`} value={level} onChange={(e) => setLevel(e.target.value)}>
          {(modelOf(role.model)?.reasoning ?? []).map((r) => <option key={r} value={r}>{label(r)}</option>)}
        </select>
        <span>{label(level)}</span><ChevronDown size={11} />
      </label>
    </span>
  );
}
