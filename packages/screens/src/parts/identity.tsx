import type { ProviderId, RoleKind } from "@shiproom/domain";
import type { ReactNode } from "react";
import { Star } from "@shiproom/design";
import { TerminalSquare, ScanEye, Hourglass, OctagonX, Pause, Moon, Radar, DraftingCompass, Database, ShieldCheck, Hammer, Shield, Eye, Palette, Gauge, Lightbulb, Accessibility, Zap, BookOpen, Rocket, UserCog } from "lucide-react";
import type { AgentStatus, Role } from "@shiproom/protocol";
import { useStore } from "../state/store";
import { useModels } from "./models";

const providerLogos = new Map([
  ["claude", new URL("../assets/providers/claude.svg", import.meta.url).href],
  ["codex", new URL("../assets/providers/openai.svg", import.meta.url).href],
  ["antigravity", new URL("../assets/providers/antigravity.svg", import.meta.url).href],
  ["gemini", new URL("../assets/providers/gemini.svg", import.meta.url).href],
  ["cursor", new URL("../assets/providers/cursor.svg", import.meta.url).href],
]);

export function ProviderMark({ id }: { id: ProviderId }) {
  const { vendorName } = useModels();
  const name = vendorName(id);
  const key = id === "gemini" && !/gemini cli/i.test(name) ? "antigravity"
    : /^(?:acp-)?cursor(?:-agent)?$/.test(id) ? "cursor" : id.replace(/^acp-/, "");
  const src = providerLogos.get(key);
  return src ? <img className="prov-mark" alt={name} title={name} src={src} />
    : <span className="prov-mark" role="img" aria-label={name} title={name}><TerminalSquare size={14} /></span>;
}

export function ModelBadge({ provider, model, reasoning }: { provider: ProviderId; model: string; reasoning?: string }) {
  const { modelName, reasoningFor } = useModels();
  return (
    <span className="model-badge" title={`${modelName(model, provider)} · Reasoning: ${reasoningFor(model, reasoning)}`}>
      <ProviderMark id={provider} />
      <span className="model-name">{modelName(model, provider)}</span>
      <span className="text-fg-3">· {reasoningFor(model, reasoning)}</span>
    </span>
  );
}

const roleIcon: Record<string, ReactNode> = {
  orchestrator: <Radar size={15} />,
  lead: <DraftingCompass size={15} />,
  implementor: <Hammer size={15} />,
  security: <Shield size={15} />,
  ux: <Eye size={15} />,
  architecture: <Gauge size={15} />,
  product: <Lightbulb size={15} />,
  ui: <Palette size={15} />,
  accessibility: <Accessibility size={15} />,
  performance: <Zap size={15} />,
  qa: <ShieldCheck size={15} />,
  data: <Database size={15} />,
  docs: <BookOpen size={15} />,
  devops: <Rocket size={15} />,
};

// Role identity: one hue per role, used flat (tint + glyph), never as decoration.
const hueById: Record<string, string> = {
  orchestrator: "--ds-role-pm", lead: "--ds-role-arch", implementor: "--ds-role-eng", qa: "--ds-role-lead", data: "--ds-role-data", devops: "--ds-role-devops", docs: "--ds-role-docs",
  architecture: "--ds-role-arch", security: "--ds-role-sec", ux: "--ds-role-ux", ui: "--ds-role-ui", product: "--ds-role-product",
  accessibility: "--ds-role-a11y", performance: "--ds-role-perf",
};
export const roleHue = (id: string) => `var(${hueById[id] ?? hueById[id.replace(/-[a-z0-9]+$/, "")] ?? "--ds-role-other"})`;

export const responseTint = (id: string) => ({ backgroundColor: `color-mix(in srgb, ${roleHue(id)} 5%, transparent)` });

// People on the team show as a monogram with a small role glyph; roles in the library show the glyph alone.
const glyphFor = (id: string) => roleIcon[id] ?? roleIcon[id.replace(/-[a-z0-9]+$/, "")] ?? <UserCog size={15} />;

export function RoleAvatar({ role, size, bare }: { role: Pick<Role, "id" | "kind"> & { name?: string }; size?: "sm" | "lg"; bare?: boolean }) {
  const glyph = glyphFor(role.id);
  // The role leads: every agent shows its role glyph. A name, when set, is a tooltip only.
  const hue = roleHue(role.id);
  if (bare) return <span className="grid place-items-center" style={{ color: hue }} title={role.name}>{glyph}</span>;
  return (
    <span className={`avatar ${size ?? ""}`} title={role.name}
      style={{ background: `color-mix(in srgb, ${hue} var(--ds-role-wash), transparent)`, color: hue, boxShadow: "none" }}>
      {glyph}
    </span>
  );
}

export function KindAvatar({ kind, size }: { kind: RoleKind; size?: "sm" | "lg" }) {
  return <RoleAvatar role={{ id: kind, kind }} size={size} />;
}

// Title first, always; the optional name is a quiet secondary label.
export function PersonName({ name, title }: { name?: string; title: string }) {
  return <span className="person-name"><b>{title}</b>{name && <span>{name}</span>}</span>;
}

const statusMap: Record<AgentStatus, { label: string; tone: string; pulse?: boolean }> = {
  working: { label: "Building", tone: "green", pulse: true },
  reviewing: { label: "Reviewing", tone: "accent", pulse: true },
  waiting: { label: "Waiting", tone: "waiting" },
  idle: { label: "Idle", tone: "" },
  stopped: { label: "Paused", tone: "" },
  blocked: { label: "Blocked", tone: "red" },
};

// A small mark in front of a state word, chosen by meaning (like Claude Code's "✱ Pondering…"):
// building cycles a star, reviewing breathes an eye, waiting shows an hourglass, blocked a stop sign, paused a pause, idle a moon.
export function StateMark({ status }: { status: AgentStatus | "paused" }) {
  const cls = "inline-block shrink-0";
  if (status === "working") return <Star />;
  if (status === "reviewing") return <ScanEye size={12} className={`${cls} breathe`} aria-hidden />;
  if (status === "waiting") return <Hourglass size={12} className={cls} aria-hidden />;
  if (status === "blocked") return <OctagonX size={12} className={cls} aria-hidden />;
  if (status === "stopped" || status === "paused") return <Pause size={12} className={cls} aria-hidden />;
  return <Moon size={12} className={cls} aria-hidden />; // idle
}

export function StatusChip({ status }: { status: AgentStatus }) {
  const s = statusMap[status];
  return (
    <span className={`chip ${s.tone}`}>
      <StateMark status={status} />
      {s.label}
    </span>
  );
}

// Role title on a soft tint of the role's colour: identity at a glance without loud text.
export function MemberLabel({ title, role, model }: { title: string; role?: Role; model?: string }) {
  const { modelName } = useModels();
  const id = model ?? role?.reportedModel ?? role?.model;
  const label = id && modelName(id, role?.provider);
  return <><span title={title}>{title}</span>{label && <>{" "}<span className="model-name" title={label}>({label})</span></>}</>;
}

export function RoleTag({ id, title, byline }: { id: string; title: string; byline?: boolean }) {
  const { mission } = useStore();
  const role = mission.team.find(r => r.title === title);
  const hue = roleHue(id);
  return (
    <span className={`inline-flex items-center gap-1 rounded-[2px] px-1.5 py-[1px] ${byline ? "briefing-author" : "text-xs"}`}
      style={{ background: `color-mix(in srgb, ${hue} var(--ds-role-wash), transparent)`, color: `color-mix(in srgb, ${hue} 70%, var(--ds-fg))` }}>
      <span aria-hidden="true" className="inline-flex shrink-0 [&>svg]:size-[12px] [&>svg]:stroke-[2.4]" style={{ color: `oklch(from ${hue} l calc(c * 1.6) h)` }}>{glyphFor(id)}</span>
      <span><MemberLabel title={title} role={role} /></span>
    </span>
  );
}
