import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../lib/store";
import { Icon } from "./Icon";
import { formatNumber, t } from "../lib/i18n";
import { timeParts } from "../lib/progress";

/**
 * Clean native indicator:
 * - Small sizes (<= 12px): calm accent indicator dot (e.g. "Resumes here" in chapter lists).
 * - Larger sizes (> 12px): minimal hairline macOS activity spinner ring.
 */
export function Orb({ size = 22 }: { size?: number }) {
  if (size <= 12) {
    const dot = Math.max(7, Math.min(size, 9));
    return (
      <span
        className="milah-indicator-dot"
        style={{ width: dot, height: dot }}
        aria-hidden="true"
      />
    );
  }
  const ring = Math.min(size, 28);
  return (
    <span
      className="milah-spinner"
      style={{ width: ring, height: ring }}
      role="status"
      aria-label="Loading"
    >
      <svg viewBox="0 0 24 24" width={ring} height={ring} fill="none" aria-hidden="true">
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="currentColor"
          strokeOpacity="0.16"
          strokeWidth="2"
        />
        <path
          d="M21 12a9 9 0 0 0-9-9"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  id,
  label,
}: {
  value: T;
  /** `title` : le nom d'une option qui n'est qu'une icône (bulle d'aide, lecteurs d'écran) */
  options: { value: T; label: ReactNode; title?: string }[];
  onChange(v: T): void;
  id: string;
  label?: string;
}) {
  const reduceMotion = useReducedMotion();
  const selected = Math.max(0, options.findIndex((option) => option.value === value));
  return (
    <div className="segmented" role="radiogroup" aria-label={label} onKeyDown={(event) => {
      const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
      const index = buttons.indexOf(event.target as HTMLButtonElement);
      if (index < 0) return;
      const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
      const next = {
        ArrowLeft: index + (rtl ? 1 : -1),
        ArrowRight: index + (rtl ? -1 : 1),
        ArrowUp: index - 1,
        ArrowDown: index + 1,
        Home: 0,
        End: options.length - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const target = (next + options.length) % options.length;
      buttons[target]?.focus();
      onChange(options[target].value);
    }}>
      {options.map((o, index) => (
        <button
          type="button"
          key={o.value}
          role="radio"
          aria-checked={o.value === value}
          tabIndex={index === selected ? 0 : -1}
          aria-label={o.title}
          title={o.title}
          className={`${o.value === value ? "on" : ""} ${o.title ? "seg-icon" : ""}`}
          onClick={() => onChange(o.value)}
        >
          {o.value === value && (
            <motion.span layoutId={reduceMotion ? undefined : `seg-${id}`} className="seg-pill" transition={{ type: "spring", stiffness: 500, damping: 38 }} />
          )}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange(v: boolean): void; label: string }) {
  return <button className={`switch ${on ? "on" : ""}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />;
}

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const reduceMotion = useReducedMotion();
  return (
    <div className="toasts" role="status" aria-live="polite">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            className={`toast ${t.kind === "error" ? "error" : ""}`}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.98 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            {t.text}
            {t.action && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  t.action!.run();
                  useApp.setState((s) => ({ toasts: s.toasts.filter((x) => x.id !== t.id) }));
                }}
              >
                {t.action.label}
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  width,
}: {
  open: boolean;
  onClose(): void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
}) {
  const titleId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (open) return;
    const remember = () => {
      if (document.activeElement instanceof HTMLElement) returnFocus.current = document.activeElement;
    };
    remember();
    document.addEventListener("focusin", remember);
    return () => document.removeEventListener("focusin", remember);
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !sheetRef.current) return;
    const sheet = sheetRef.current;
    const trigger = returnFocus.current ?? document.activeElement;
    if (!sheet.contains(document.activeElement)) sheet.focus();
    return () => {
      if (trigger instanceof HTMLElement && !sheet.contains(trigger) && trigger.isConnected) trigger.focus();
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="scrim"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            ref={sheetRef}
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            onKeyDown={(event) => {
              if (event.key !== "Tab" || !event.currentTarget.contains(event.target as Node)) return;
              const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
                'button, input, select, textarea, a[href], [tabindex]',
              )).filter((item) => item.tabIndex >= 0 && !item.matches(":disabled") && item.getClientRects().length);
              const index = focusable.indexOf(document.activeElement as HTMLElement);
              const end = event.shiftKey ? 0 : focusable.length - 1;
              if (index >= 0 && index !== end) return;
              event.preventDefault();
              focusable[event.shiftKey ? focusable.length - 1 : 0]?.focus();
            }}
            style={width ? { width: `min(${width}px, 100%)` } : undefined}
            initial={reduceMotion ? false : { opacity: 0, y: 10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.99 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.17, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="sheet-head">
              <h2 id={titleId}>{title}</h2>
              <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Fermer", "Close")} title={t("Fermer", "Close")}>
                <Icon name="close" />
              </button>
            </div>
            <div className="sheet-body">{children}</div>
            {footer && <div className="sheet-foot">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Lumière qui suit le pointeur sur une surface (.glow-surface). */
export function useGlow<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const onMouseMove = useCallback((e: React.MouseEvent) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - r.left}px`);
    el.style.setProperty("--my", `${e.clientY - r.top}px`);
  }, []);
  return { ref, onMouseMove };
}

/** Place d'un menu ouvert, en coordonnées de la fenêtre. */
interface MenuSpot {
  top: number;
  left: number;
  maxHeight: number;
  /** ouvert au-dessus de son bouton, faute de place dessous */
  up: boolean;
}

/**
 * Menu déroulant. Il est posé à la racine de la page (portail) et placé d'après son
 * bouton : rendu dans la carte, il passait sous la carte suivante (chaque case animée
 * forme sa propre couche) et se faisait couper par les rangées qui défilent.
 */
export function Menu({
  anchor,
  open,
  onClose,
  children,
  align = "left",
}: {
  anchor: ReactNode;
  open: boolean;
  onClose(): void;
  children: ReactNode;
  align?: "left" | "right";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  // A shelf can contain dozens of idle menus. Only mount a portal while visible or exiting.
  const [present, setPresent] = useState(open);
  const [spot, setSpot] = useState<MenuSpot | null>(null);
  const place = useCallback(() => {
    const a = ref.current?.getBoundingClientRect();
    const el = box.current;
    if (!a || !el) return;
    // offsetWidth et offsetHeight ignorent l'animation d'entrée (échelle)
    const w = el.offsetWidth;
    const h = el.scrollHeight + el.offsetHeight - el.clientHeight;
    const edge = 8;
    const gap = 6;
    const vw = window.innerWidth;
    const dockTop = document.querySelector(".immersive-dock-wrap")?.getBoundingClientRect().top;
    const bottom = (dockTop && a.bottom < dockTop ? dockTop : window.innerHeight) - edge;
    const above = Math.max(0, Math.min(a.top - gap, bottom) - edge);
    const below = Math.max(0, bottom - Math.max(edge, a.bottom + gap));
    const up = h > below && above > below;
    const maxHeight = up ? above : below;
    const top = up ? Math.min(a.top - gap, bottom) - Math.min(h, maxHeight) : Math.max(edge, a.bottom + gap);
    const left = Math.max(edge, Math.min(align === "right" ? a.right - w : a.left, vw - edge - w));
    setSpot((s) => (s && s.top === top && s.left === left && s.up === up && s.maxHeight === maxHeight
      ? s
      : { top, left, up, maxHeight }));
  }, [align]);
  useLayoutEffect(() => {
    if (open) setPresent(true);
    if (open && !document.documentElement.classList.contains("compact")) place();
    else setSpot(null);
  }, [open, place]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target) || box.current?.contains(target)) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const active = document.activeElement;
      const inMenu = box.current?.contains(active);
      if (event.key === "Escape") {
        event.preventDefault();
        if (inMenu) ref.current?.querySelector<HTMLElement>("button")?.focus();
        onClose();
        return;
      }
      if (!inMenu && !ref.current?.contains(active)) return;
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      const items = Array.from(box.current?.querySelectorAll<HTMLElement>(
        ':is(.menu-item, [role^="menuitem"], .reading-actions button):not(:disabled, [aria-disabled="true"])',
      ) ?? []).filter((item) => item.getClientRects().length);
      if (!items.length) return;
      event.preventDefault();
      const current = items.indexOf(active as HTMLElement);
      const index = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 :
        event.key === "ArrowDown" ? (current + 1) % items.length :
          current < 1 ? items.length - 1 : current - 1;
      items[index].focus();
    };
    // la page défile ou change de taille : le menu suit son bouton (pas la feuille de l'iPhone)
    const follow = () => !document.documentElement.classList.contains("compact") && place();
    window.addEventListener("mousedown", onDown);
    window.addEventListener("touchstart", onDown, { passive: true });
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", follow);
    window.addEventListener("scroll", follow, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("touchstart", onDown);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", follow);
      window.removeEventListener("scroll", follow, true);
    };
  }, [open, onClose, place]);
  // iPhone (écran étroit) : une feuille qui monte du bas, sous le pouce, qu'on referme en la tirant
  const sheet = typeof document !== "undefined" && document.documentElement.classList.contains("compact");
  if (sheet)
    return (
      <div ref={ref} className={`menu-anchor ${open ? "open" : ""}`} style={{ position: "relative" }}>
        {anchor}
        {(open || present) && createPortal(
          <AnimatePresence onExitComplete={() => setPresent(false)}>
            {open && (
              <motion.div key="scrim" className="m-scrim menu-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
            )}
            {open && (
              <motion.div
                key="sheet"
                ref={box}
                className="menu menu-sheet"
                role="menu"
                initial={{ y: "110%" }}
                animate={{ y: 0 }}
                exit={{ y: "110%" }}
                transition={{ type: "spring", stiffness: 520, damping: 42 }}
                drag="y"
                dragConstraints={{ top: 0, bottom: 0 }}
                dragElastic={{ top: 0.05, bottom: 0.6 }}
                onDragEnd={(_, info) => (info.offset.y > 70 || info.velocity.y > 500) && onClose()}
              >
                <span className="m-grabber" aria-hidden="true" />
                {children}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
      </div>
    );
  return (
    <div ref={ref} className={`menu-anchor ${open ? "open" : ""}`} style={{ position: "relative" }}>
      {anchor}
      {(open || present) && createPortal(
        <AnimatePresence onExitComplete={() => setPresent(false)}>
          {open && (
            <motion.div
              ref={box}
              className="menu"
              role="menu"
              style={{
                position: "fixed",
                top: spot?.top ?? 0,
                left: spot?.left ?? 0,
                maxHeight: spot?.maxHeight,
                overflowY: "auto",
                visibility: spot ? "visible" : "hidden",
                transformOrigin: `${align === "right" ? "right" : "left"} ${spot?.up ? "bottom" : "top"}`,
              }}
              initial={reduceMotion ? false : { opacity: 0, y: spot?.up ? 4 : -4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: spot?.up ? 3 : -3, scale: 0.985 }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.13, ease: [0.22, 1, 0.36, 1] }}
            >
              {children}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}

/** Nombre qui monte doucement vers sa valeur. */
export function CountUp({ value, duration = 900 }: { value: number; duration?: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(a + (value - a) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <>{formatNumber(shown)}</>;
}

/** Durée mise en forme : chiffres en grand, unités en petit (« 1 h 24 min »). */
export function Duration({ secs }: { secs: number }) {
  return (
    <span className="dur">
      {timeParts(secs).map(([v, u], i) => (
        <span key={i}>
          {i > 0 && " "}
          {v}
          <small>{u}</small>
        </span>
      ))}
    </span>
  );
}

/** « Revenir en haut » : apparaît quand on est bien descendu dans une vue qui défile. */
export function ScrollTop({ target, after = 480 }: { target: RefObject<HTMLElement | null>; after?: number }) {
  const [shown, setShown] = useState(false);
  const still = useReducedMotion();
  useEffect(() => {
    const el = target.current;
    if (!el) return;
    const onScroll = () => setShown(el.scrollTop > after);
    onScroll();
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [target, after]);
  return (
    <AnimatePresence>
      {shown && (
        <motion.button
          className="scroll-top"
          onClick={() => target.current?.scrollTo({ top: 0, behavior: still ? "auto" : "smooth" })}
          aria-label={t("Revenir en haut", "Back to top")}
          title={t("Revenir en haut", "Back to top")}
          initial={{ opacity: 0, y: 14, scale: 0.86 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.9, transition: { duration: 0.16, ease: "easeOut" } }}
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.92 }}
          transition={{ type: "spring", stiffness: 380, damping: 26 }}
        >
          <Icon name="up" size={18} stroke={2.2} />
        </motion.button>
      )}
    </AnimatePresence>
  );
}
