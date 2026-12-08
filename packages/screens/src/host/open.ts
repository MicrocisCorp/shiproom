import type { Opener } from "@shiproom/catalog";
import "./folder";

/**
 * Opens what an agent named (a file, a folder, a web page) in the owner's own app for it, through the desktop
 * app. `base` is the project's folder, for a path named from inside it. Without the desktop app, there is
 * nothing to open things with, and what is named is drawn as text.
 */
export function openerFor(base: string): Opener | null {
  const open = typeof window === "undefined" ? undefined : window.shiproom?.open;
  if (!open) return null;
  return (target) => open(target, base).catch(() => "refused" as const);
}
