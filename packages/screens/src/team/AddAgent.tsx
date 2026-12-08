import { useMemo, useState } from "react";
import { Check, ListChecks, Plus, ScrollText, Search } from "lucide-react";
import { type AgentTemplate } from "@shiproom/domain";
import { blankAgent } from "@shiproom/role-packs";
import { useStore } from "../state/store";
import { Sheet } from "@shiproom/design";
import { ModelBadge, RoleAvatar } from "../parts/identity";

const groups: AgentTemplate["group"][] = ["Leadership", "Build", "Review", "Quality", "Operations"];

export function AddAgentSheet() {
  const { state, mission, dispatch } = useStore();
  const [q, setQ] = useState("");
  const onTeam = new Set(mission.team.map((r) => r.templateId));
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return state.templates.filter((t) => !s || `${t.title} ${t.summary} ${t.rules.join(" ")} ${t.checks.join(" ")}`.toLowerCase().includes(s));
  }, [q, state.templates]);
  const pick = (template: AgentTemplate) => dispatch({ type: "sheet", sheet: { kind: "agent", template } });
  const create = (kind: "implementor" | "reviewer") => pick({ ...blankAgent(kind), title: q.trim() && list.length === 0 ? q.trim().replace(/\b\w/g, (c) => c.toUpperCase()) : "" });
  const close = () => dispatch({ type: "sheet", sheet: null });

  return (
    <Sheet width={820} onClose={close} title="Add an agent" subtitle="Pick a specialist to start from its rules and checklist, or create your own. You can edit everything on the next step.">
      <div className="row" style={{ gap: 10 }}>
        <div className="search grow">
          <Search size={14} className="faint" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search specialists, rules or checks" aria-label="Search the agent library" />
        </div>
        {/* Engineer or reviewer is chosen here and fixed after: a reviewer reads and never edits. */}
        <button className="btn" onClick={() => create("implementor")}><Plus size={13} /> New engineer</button>
        <button className="btn primary" onClick={() => create("reviewer")}><Plus size={13} /> New reviewer</button>
      </div>

      {list.length === 0 && (
        <div className="empty">
          <b>No specialist matches “{q}”.</b>
          <span>Create it as a new engineer or reviewer and write its rules yourself.</span>
        </div>
      )}

      {groups.map((g) => {
        const items = list.filter((t) => t.group === g);
        if (!items.length) return null;
        return (
          <div key={g}>
            <div className="section-title" style={{ marginBottom: 8 }}>{g}</div>
            <div className="lib-grid">
              {items.map((t) => (
                <button key={t.id} className="lib-card" onClick={() => pick(t)}>
                  <div className="row" style={{ gap: 10 }}>
                    <RoleAvatar role={{ id: t.id, kind: t.kind }} size="sm" />
                    <b className="grow">{t.title}</b>
                    {onTeam.has(t.id) && <span className="chip green"><Check size={10} /> On team</span>}
                  </div>
                  <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>{t.summary}</div>
                  <div className="row faint" style={{ fontSize: 12.5, marginTop: 8, gap: 12 }}>
                    <span className="row" style={{ gap: 4 }}><ScrollText size={11} /> {t.rules.length} rules</span>
                    <span className="row" style={{ gap: 4 }}><ListChecks size={11} /> {t.checks.length} checks</span>
                    <span className="grow" />
                    <ModelBadge provider={t.provider} model={t.model} />
                  </div>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </Sheet>
  );
}
