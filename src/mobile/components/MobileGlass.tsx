import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import type { PaperTheme } from "../types";

/** Apple Designing Fluid Interfaces rubber-band resistance past a boundary. */
function rubberband(overshoot: number, dimension: number, constant = 0.42): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/** Apple Designing Fluid Interfaces exponential momentum projection (px). */
function projectVelocity(velocityPxPerSec: number, decelerationRate = 0.992): number {
  return ((velocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Reusable Liquid Glass bottom sheet with native iOS 1:1 swipe-to-dismiss:
 * - Tracks the finger 1:1 via direct DOM transform writes (zero React re-renders while dragging).
 * - Linked backdrop opacity derived directly from drag progress.
 * - Rubber-bands gently when pulled upward past its resting detent.
 * - Dismisses on distance OR flick velocity via exponential momentum projection.
 * - Yields cleanly to inner list scrolling when scrollTop > 0.
 */
export function MobileSheet({
  open,
  title,
  onClose,
  ariaLabel,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  ariaLabel?: string;
  children: ReactNode;
}) {
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    active: boolean;
    fromHandle: boolean;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const sheet = sheetRef.current;
    const focusables = () =>
      sheet
        ? [...sheet.querySelectorAll<HTMLElement>(
            'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
          )].filter((el) => el.offsetParent !== null)
        : [];
    const first = focusables()[0];
    if (first && sheet && !sheet.contains(document.activeElement)) {
      first.focus({ preventScroll: true });
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !sheet) return;
      const list = focusables();
      if (!list.length) {
        e.preventDefault();
        return;
      }
      const start = list[0];
      const end = list[list.length - 1];
      if (e.shiftKey && (document.activeElement === start || !sheet.contains(document.activeElement))) {
        e.preventDefault();
        end.focus();
      } else if (!e.shiftKey && (document.activeElement === end || !sheet.contains(document.activeElement))) {
        e.preventDefault();
        start.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (prevFocus && prevFocus.isConnected) {
        prevFocus.focus({ preventScroll: true });
      }
    };
  }, [open, onClose]);

  if (!open) return null;

  const resetSheetPosition = () => {
    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;
    if (sheet) {
      delete sheet.dataset.swiping;
      sheet.style.transform = "";
    }
    if (backdrop) {
      delete backdrop.dataset.swiping;
      backdrop.style.backgroundColor = "";
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("input, textarea, select, [data-swipe-ignore]")) return;
    const sheet = sheetRef.current;
    if (!sheet) return;
    const fromHandle = Boolean(target?.closest(".m-sheet-grab-zone"));
    // Allow dragging from the grab zone anytime, or from the sheet body when scrolled to top
    if (!fromHandle && sheet.scrollTop > 2) return;

    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      lastY: e.clientY,
      lastTime: performance.now(),
      velocityY: 0,
      active: false,
      fromHandle,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !sheet) return;

    const dy = e.clientY - drag.startY;
    if (!drag.active) {
      // Hysteresis: wait ~8px before committing so taps & inner scroll stay crisp
      if (Math.abs(dy) < 8) return;
      if (!drag.fromHandle && (dy < 0 || sheet.scrollTop > 2)) {
        dragRef.current = null;
        return;
      }
      drag.active = true;
      sheet.dataset.swiping = "true";
      if (backdrop) backdrop.dataset.swiping = "true";
      try {
        sheet.setPointerCapture(e.pointerId);
      } catch {
        // ignore if capture is unavailable
      }
    }

    const now = performance.now();
    const dt = Math.max(1, now - drag.lastTime);
    const instantVelocity = ((e.clientY - drag.lastY) / dt) * 1000;
    drag.velocityY = drag.velocityY * 0.45 + instantVelocity * 0.55;
    drag.lastY = e.clientY;
    drag.lastTime = now;

    const height = Math.max(240, sheet.getBoundingClientRect().height);
    const translateY = dy >= 0 ? dy : rubberband(dy, height * 0.35, 0.35);
    sheet.style.transform = `translate3d(0, ${translateY.toFixed(1)}px, 0)`;

    if (backdrop) {
      const progress = Math.min(1, Math.max(0, dy / (height * 0.9)));
      const alpha = 0.34 * (1 - progress * 0.85);
      backdrop.style.backgroundColor = `rgba(0, 0, 0, ${alpha.toFixed(3)})`;
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const drag = dragRef.current;
    const sheet = sheetRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;

    if (!drag.active || !sheet) return;
    try {
      if (sheet.hasPointerCapture(e.pointerId)) sheet.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    const dy = Math.max(0, e.clientY - drag.startY);
    const height = Math.max(220, sheet.getBoundingClientRect().height);
    const projected = dy + projectVelocity(Math.max(0, drag.velocityY), 0.988);
    const shouldDismiss = !cancelled && (dy > height * 0.34 || drag.velocityY > 520 || projected > height * 0.58);

    if (shouldDismiss) {
      delete sheet.dataset.swiping;
      if (backdropRef.current) {
        delete backdropRef.current.dataset.swiping;
        backdropRef.current.style.backgroundColor = "rgba(0, 0, 0, 0)";
      }
      sheet.style.transform = `translate3d(0, ${Math.round(height + 40)}px, 0)`;
      window.setTimeout(onClose, 180);
    } else {
      resetSheetPosition();
    }
  };

  return (
    <div
      ref={backdropRef}
      className="m-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        className="m-modal-sheet m-glass-surface"
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel || title}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishDrag(e, false)}
        onPointerCancel={(e) => finishDrag(e, true)}
      >
        <div className="m-sheet-grab-zone">
          <div className="m-sheet-handle" aria-hidden="true" />
          <div className="m-sheet-header">
            <h2 className="m-sheet-title">{title}</h2>
            <button
              type="button"
              className="m-icon-btn m-icon-btn--quiet"
              aria-label={`Close ${title.toLowerCase()}`}
              onClick={onClose}
            >
              <X size={17} strokeWidth={1.8} />
            </button>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Non-blocking floating Liquid Glass card (used for the Reader Word Card).
 * Supports 1:1 downward swipe-to-dismiss while keeping prose interactive behind it.
 */
export function MobileFloatingCard({
  ariaLabel,
  onDismiss,
  children,
}: {
  ariaLabel: string;
  onDismiss: () => void;
  children: ReactNode;
}) {
  const cardRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startY: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    active: boolean;
  } | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, [data-swipe-ignore]")) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      lastY: e.clientY,
      lastTime: performance.now(),
      velocityY: 0,
      active: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    const card = cardRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !card) return;
    const dy = e.clientY - drag.startY;
    if (!drag.active) {
      if (Math.abs(dy) < 7) return;
      drag.active = true;
      card.dataset.swiping = "true";
      try {
        card.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    const now = performance.now();
    const dt = Math.max(1, now - drag.lastTime);
    drag.velocityY = drag.velocityY * 0.45 + (((e.clientY - drag.lastY) / dt) * 1000) * 0.55;
    drag.lastY = e.clientY;
    drag.lastTime = now;

    const translateY = dy >= 0 ? dy : rubberband(dy, 72, 0.3);
    const opacity = dy > 0 ? Math.max(0.25, 1 - dy / 170) : 1;
    card.style.transform = `translate3d(0, ${translateY.toFixed(1)}px, 0)`;
    card.style.opacity = opacity.toFixed(3);
  };

  const finishDrag = (e: React.PointerEvent<HTMLElement>, cancelled = false) => {
    const drag = dragRef.current;
    const card = cardRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (!drag.active || !card) return;
    try {
      if (card.hasPointerCapture(e.pointerId)) card.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const dy = Math.max(0, e.clientY - drag.startY);
    delete card.dataset.swiping;
    if (!cancelled && (dy > 52 || drag.velocityY > 420)) {
      card.style.transform = "translate3d(0, 120%, 0)";
      card.style.opacity = "0";
      window.setTimeout(onDismiss, 150);
    } else {
      card.style.transform = "";
      card.style.opacity = "";
    }
  };

  return (
    <section
      ref={cardRef}
      className="m-word-sheet m-glass-surface"
      aria-label={ariaLabel}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishDrag(e, false)}
      onPointerCancel={(e) => finishDrag(e, true)}
    >
      <div className="m-card-grabber" aria-hidden="true" />
      {children}
    </section>
  );
}

/**
 * Reusable iOS Liquid Glass segmented control (aligned with desktop MilahSegmented).
 */
export function MobileSegmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: ReactNode; ariaLabel?: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div
      className="m-segmented-control"
      role="radiogroup"
      aria-label={label}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={option.ariaLabel}
            className="m-segmented-option"
            data-active={active}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

const PAPER_SWATCHES: {
  id: PaperTheme;
  label: string;
  swatch?: [string, string];
}[] = [
  { id: "auto", label: "Auto" },
  { id: "light", label: "Light", swatch: ["#ffffff", "#1c1d20"] },
  { id: "paper", label: "Paper", swatch: ["#f6f1e6", "#191612"] },
  { id: "dark", label: "Dark", swatch: ["#000000", "#f3f3f3"] },
];

/**
 * Circular Aa theme swatch picker matching macOS Display.tsx PaperPicker.
 */
export function MobilePaperPicker({
  value,
  fontFamily,
  onChange,
}: {
  value: PaperTheme;
  fontFamily?: string;
  onChange: (theme: PaperTheme) => void;
}) {
  return (
    <div className="m-paper-picker" role="radiogroup" aria-label="Reading theme">
      {PAPER_SWATCHES.map((p) => {
        const active = value === p.id;
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={active}
            className="m-paper-option"
            data-active={active}
            onClick={() => onChange(p.id)}
          >
            <span className="m-paper-dot">
              {active && <span className="m-paper-ring" aria-hidden="true" />}
              <span
                className={`m-paper-swatch${p.id === "auto" ? " is-auto" : ""}`}
                style={
                  p.swatch
                    ? { background: p.swatch[0], color: p.swatch[1], fontFamily }
                    : { fontFamily }
                }
              >
                {p.id === "auto" ? (
                  <>
                    <i className="m-paper-half day">A</i>
                    <i className="m-paper-half night">a</i>
                  </>
                ) : (
                  "Aa"
                )}
              </span>
            </span>
            <span className="m-paper-name">{p.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Gentle iOS left-edge swipe-back recognizer (starts within 26px of left edge,
 * commits when dragged right > 72px with horizontal dominance).
 */
export function useEdgeSwipeBack(enabled: boolean, onBack: () => void) {
  const ref = useRef<{ x: number; y: number; time: number } | null>(null);

  return {
    onTouchStart: (e: React.TouchEvent) => {
      if (!enabled || e.touches.length !== 1) return;
      const touch = e.touches[0];
      if (touch.clientX <= 26) {
        ref.current = { x: touch.clientX, y: touch.clientY, time: performance.now() };
      } else {
        ref.current = null;
      }
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const start = ref.current;
      ref.current = null;
      if (!enabled || !start || !e.changedTouches.length) return;
      const touch = e.changedTouches[0];
      const dx = touch.clientX - start.x;
      const dy = Math.abs(touch.clientY - start.y);
      const dt = Math.max(1, performance.now() - start.time);
      const velocityX = (dx / dt) * 1000;
      if ((dx > 76 || (dx > 42 && velocityX > 360)) && dx > dy * 1.6) {
        onBack();
      }
    },
    onTouchCancel: () => {
      ref.current = null;
    },
  };
}
