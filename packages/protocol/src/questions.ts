// A provider supplies the wording and choices. Its adapter maps the ordered answers back to its wire IDs.
export interface ProviderQuestion {
  prompt: string;
  options: { label: string; description: string }[];
  multiple: boolean;
  other: boolean;
  secret: boolean;
}
export type ProviderAnswers = string[][];

export function isQuestions(value: unknown): value is ProviderQuestion[] {
  return Array.isArray(value) && value.length > 0 && value.every(q => q &&
    typeof q.prompt === "string" && !!q.prompt && ["multiple","other","secret"].every(k => typeof q[k] === "boolean") &&
    Array.isArray(q.options) && q.options.every((o: ProviderQuestion["options"][number]) => o && typeof o.label === "string" && typeof o.description === "string"));
}
export function isAnswers(value: unknown): value is ProviderAnswers {
  return Array.isArray(value) && value.every(row => Array.isArray(row) && row.every(answer => typeof answer === "string"));
}
export function validAnswers(questions: ProviderQuestion[], answers?: ProviderAnswers) {
  return !!answers && answers.length === questions.length && questions.every((q, i) => {
    const row = answers[i];
    return row && row.length > 0 && (q.multiple || row.length === 1) &&
      row.every(value => value.trim() && (q.other || q.options.some(o => o.label === value)));
  });
}
