// What the owner set that belongs to no project, worked out from the settings that were written down.
import type { AgentTemplate } from "@shiproom/domain";
import type { Rule } from "@shiproom/protocol";
import type { Setting } from "./facts";

export interface Settings {
  teamSpeed?: import("@shiproom/protocol").TeamSpeed;
  providerModes?: import("@shiproom/protocol").ProviderModes;
  autonomy: Record<string, Rule>;
  templates: AgentTemplate[];
  /** The project the owner last looked at ("" when there is none). */
  open: string;
}

export function setting(s: Settings, f: Setting): Settings {
  switch (f.type) {
    // Only the things there is a rule for can be given one.
    case "team-speed": return { ...s, teamSpeed: f.speed };
    case "provider-mode": return { ...s, providerModes: { ...s.providerModes, [f.provider]: f.mode } };
    case "autonomy": return Object.hasOwn(s.autonomy, f.what) && s.autonomy[f.what] !== f.rule ? { ...s, autonomy: { ...s.autonomy, [f.what]: f.rule } } : s;
    case "template-set": return { ...s, templates: s.templates.some((t) => t.id === f.template.id) ? s.templates.map((t) => (t.id === f.template.id ? f.template : t)) : [...s.templates, f.template] };
    case "template-removed": return s.templates.some((t) => t.id === f.id) ? { ...s, templates: s.templates.filter((t) => t.id !== f.id) } : s;
    case "opened": return s.open === f.id ? s : { ...s, open: f.id };
  }
}
