import type { ProviderQuestion } from "@shiproom/protocol";

// Retain the provider's question order and labels. Refuse malformed forms as a unit.
export function questionsFrom(raw: unknown, provider: "claude" | "codex"): ProviderQuestion[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return;
  const out: ProviderQuestion[] = [];
  const ids = new Set<string>();
  for (const q of raw) {
    if (!q || typeof q.question !== "string" || !q.question.trim()) return;
    const id = provider === "claude" ? q.question : q.id;
    if (typeof id !== "string" || !id || ids.has(id)) return;
    ids.add(id);
    const options = q.options ?? [];
    if (!Array.isArray(options) || options.some(o => !o || typeof o.label !== "string" || !o.label)) return;
    out.push({ prompt: q.question, options: options.map(o => ({ label: o.label, description: typeof o.description === "string" ? o.description : "" })),
      multiple: provider === "claude" && q.multiSelect === true, other: provider === "claude" || !!q.isOther || !options.length, secret: q.isSecret === true });
  }
  return out;
}
