// How the agents' actions are approved (the Project Lead's alone, or while a team runs the engineers'), chosen in the composer like the approval picker in ChatGPT and
// Codex. One level for the project: every agent that changes code follows it; reviewers always only read.
// Full access is confirmed before it takes effect, since it lets the agent do anything on the Mac unasked.
import { NEW_PROJECT_PERMISSION, PERMISSIONS, type Permission } from "@shiproom/domain";
import { PERMISSION_ABOUT, PERMISSION_NAME } from "@shiproom/protocol";
import { BadgeCheck, Check, ChevronDown, Eye, Hand, ShieldAlert } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useStore } from "../state/store";

const ICON: Record<Permission, typeof Eye> = { read: Eye, ask: Hand, auto: BadgeCheck, full: ShieldAlert };

export function PermissionSwitch() {
  const { state, mission: m, dispatch, toast } = useStore();
  // While a team runs, the Project Lead only reads and the engineers are the ones whose actions are approved.
  const whose = state.runsTeam ? "the engineers'" : "the Project Lead's";
  const level: Permission = m.permission ?? NEW_PROJECT_PERMISSION;
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const Icon = ICON[level];

  const close = (focusButton = false) => {
    setOpen(false); setConfirming(false);
    if (focusButton) root.current?.querySelector<HTMLButtonElement>("button")?.focus();
  };
  const choose = (next: Permission) => {
    if (next === "full" && level !== "full" && !confirming) return setConfirming(true);
    close(true);
    if (next === level) return;
    dispatch({ type: "set-permission", project: m.meta.id, level: next });
    toast(`${PERMISSION_NAME[next]} from the next message.`, "permission");
  };

  // Opened, the current level has focus; a click anywhere else closes the menu.
  useEffect(() => {
    if (!open) return;
    items.current[PERMISSIONS.indexOf(level)]?.focus();
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) close(); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const onMenuKey = (e: KeyboardEvent) => {
    const at = items.current.findIndex((b) => b === document.activeElement);
    const move = (to: number) => { e.preventDefault(); items.current[(to + PERMISSIONS.length) % PERMISSIONS.length]?.focus(); };
    if (e.key === "ArrowDown") move(at + 1);
    else if (e.key === "ArrowUp") move(at - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(PERMISSIONS.length - 1);
    else if (e.key === "Escape") { e.preventDefault(); close(true); }
    else if (e.key === "Tab") close();
  };

  if (m.sessionParent && !m.checkout) return <span className="perm-button" title="Enable coding to edit project files"><Eye size={13} />Read only</span>;
  return (
    <span ref={root} className="perm-switch relative inline-flex">
      <button type="button" className={`perm-button ${level === "full" ? "risky" : ""}`} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
        aria-label={`Approvals: ${PERMISSION_NAME[level]}`} title={`How ${whose} actions are approved`} onClick={() => (open ? close() : setOpen(true))}>
        <Icon size={13} aria-hidden />{PERMISSION_NAME[level]}<ChevronDown size={11} aria-hidden />
      </button>
      {open && (
        <div id={menuId} role="menu" aria-label={`How should ${whose} actions be approved?`} className="perm-menu" onKeyDown={onMenuKey}>
          <div className="perm-head">How should {whose} actions be approved?</div>
          {PERMISSIONS.map((p, i) => {
            const ItemIcon = ICON[p];
            const asking = p === "full" && confirming;
            return (
              <div key={p}>
                <button ref={(b) => { items.current[i] = b; }} type="button" role="menuitemradio" aria-checked={p === level}
                  className={`perm-item ${p === "full" ? "risky" : ""}`} onClick={() => choose(p)}>
                  <ItemIcon size={15} className="perm-icon" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="perm-name">{PERMISSION_NAME[p]}</span>
                    <span className="perm-about">{PERMISSION_ABOUT[p]}</span>
                  </span>
                  {p === level && <Check size={14} className="perm-check" aria-hidden />}
                </button>
                {asking && (
                  <div className="perm-confirm" role="group" aria-label="Confirm full access">
                    <span>{state.runsTeam ? "Every engineer on the team" : "The Project Lead and every agent that changes code"} will act without asking you, anywhere on this computer.</span>
                    <span className="mt-2 flex justify-end gap-2">
                      <button type="button" className="btn" onClick={() => setConfirming(false)}>Cancel</button>
                      <button type="button" className="btn danger" autoFocus onClick={() => choose("full")}>Allow full access</button>
                    </span>
                  </div>
                )}
              </div>
            );
          })}
          <div className="perm-foot">Reviewers always only read.</div>
        </div>
      )}
    </span>
  );
}
