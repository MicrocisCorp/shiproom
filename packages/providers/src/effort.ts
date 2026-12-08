// Keep each CLI's picker order and vocabulary, including levels added after Shiproom was built.
export const effortLabel = (value: unknown): string | undefined =>
  typeof value === "string" && /^[a-z][a-z0-9_-]*$/.test(value)
    ? value === "xhigh" ? "Extra high" : value[0].toUpperCase() + value.slice(1)
    : undefined;

export const effortOption = (label: string) => label === "Extra high" ? "xhigh" : label.toLowerCase();
