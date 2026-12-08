// Small controls every screen uses. They know nothing about Shiproom: they take values and report changes.
import { useEffect, useState, type ReactNode } from "react";

// A star that cycles while something is being worked on. It stays still when the system asks for reduced motion.
const STAR = ["·", "✢", "✳", "✶", "✻", "✽", "✻", "✶", "✳", "✢"];
const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
export function Star() {
  const [i, setI] = useState(2);
  useEffect(() => { if (reduced()) return; const t = setInterval(() => setI((n) => (n + 1) % STAR.length), 130); return () => clearInterval(t); }, []);
  return <span aria-hidden className="inline-block w-[1em] text-center leading-none">{STAR[i]}</span>;
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button role="switch" aria-checked={on} aria-label={label} className={`toggle ${on ? "on" : ""}`} onClick={() => onChange(!on)} />;
}

// An option can carry a small icon in front of its label; the label is always there, the icon never stands alone.
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string; icon?: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup">
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} className={value === o.id ? "on" : ""} onClick={() => onChange(o.id)}>
          {o.icon && <span className="seg-icon" aria-hidden>{o.icon}</span>}{o.label}
        </button>
      ))}
    </div>
  );
}
