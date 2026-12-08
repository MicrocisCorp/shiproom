import { useSyncExternalStore } from "react";

const query = "(prefers-color-scheme: dark)";
function subscribe(notify: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

export function useDarkAppearance() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}
