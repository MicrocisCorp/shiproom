import { accessOf, type AgentTemplate } from "@shiproom/domain";

export function validatePacks(packs: AgentTemplate[]): void {
  const ids = new Set<string>();
  for (const pack of packs) {
    if (!/^[a-z][a-z0-9-]*$/.test(pack.id) || ids.has(pack.id)) {
      throw new Error(`Invalid or repeated role ID: ${pack.id}`);
    }
    ids.add(pack.id);
    for (const key of ["title", "summary", "focus", "trigger", "provider", "model"] as const) {
      if (!pack[key].trim()) throw new Error(`${pack.id} needs a ${key}`);
    }
    if (pack.authority !== accessOf(pack.kind)) throw new Error(`${pack.id} has the wrong authority for its role`);
    for (const key of ["rules", "checks"] as const) {
      const items = pack[key].map(item => item.trim());
      if (!items.length || items.includes("") || new Set(items).size !== items.length) {
        throw new Error(`${pack.id} needs distinct, nonempty ${key}`);
      }
    }
  }
}
