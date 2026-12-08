// How a catch is worded on screen. What a catch is, and how catches are added up, lives in @shiproom/domain.
import type { Catch } from "@shiproom/domain";

export const stageWords: Record<Catch["stage"], { where: string; before: string; label: string }> = {
  plan: { where: "plan", before: "before anything was built on it", label: "In a plan" },
  review: { where: "change", before: "before it merged", label: "In review" },
  update: { where: "update to you", before: "before it reached you", label: "In an update" },
};

export const names = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
export const fmtHours = (h: number) => h > 0 && h < 1
  ? (h < 1 / 60 ? "<1 min" : `${Math.round(h * 60)} min`)
  : `${Number(h.toFixed(1))} h`;
export const fmtUsd = (n: number) => n > 0 && n < 0.01 ? "<$0.01" : n.toLocaleString("en-US", {
  style: "currency", currency: "USD", minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2,
});
