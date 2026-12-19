import { motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { t } from "../../lib/i18n";

const CARD_W = 316;
const EDGE = 14;
const GAP = 16;

interface Place {
  left: number;
  top: number;
  width: number;
  side: "right" | "left" | "below" | "above";
  maxH: number;
}

interface Props {
  col: RefObject<HTMLDivElement | null>;
  page: RefObject<HTMLDivElement | null>;
  scroller: RefObject<HTMLDivElement | null>;
  a: number;
  b: number;
  layout: string;
  passive?: boolean;
  children: ReactNode;
}

/**
 * Margin-anchored floating word lookup card (active when the sidebar is closed).
 * Places the card in the immediate left or right margin beside the prose column
 * so it never covers reading text; falls back cleanly on narrow viewports.
 */
export function WordFloat({ col, page, scroller, a, b, layout, passive, children }: Props) {
  const [place, setPlace] = useState<Place | null>(null);
  const [seen, setSeen] = useState(false);
  const prevFocus = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (passive) return;
    prevFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const node = dialogRef.current;
    return () => {
      const target = prevFocus.current;
      prevFocus.current = null;
      const active = document.activeElement;
      if (target && target.isConnected && (!active || active === document.body || !node || node.contains(active))) {
        target.focus({ preventScroll: true });
      }
    };
  }, [passive]);

  useLayoutEffect(() => {
    const box = col.current;
    if (!box) return;
    const measure = () => {
      const pageEl = page.current;
      const ea = pageEl?.querySelector<HTMLElement>(`[data-i="${a}"]`);
      const eb = pageEl?.querySelector<HTMLElement>(`[data-i="${b}"]`) ?? ea;
      if (!pageEl || !ea || !eb) return setSeen(false);

      const c = box.getBoundingClientRect();
      const pr = pageEl.getBoundingClientRect();
      const ra = ea.getBoundingClientRect();
      const rb = eb.getBoundingClientRect();

      const wordTop = Math.min(ra.top, rb.top) - c.top;
      const wordBottom = Math.max(ra.bottom, rb.bottom) - c.top;
      const wordCenterX = (Math.min(ra.left, rb.left) + Math.max(ra.right, rb.right)) / 2;
      const pageCenterX = pr.left + pr.width / 2;

      const over = [".reader-top", ".video-stage"].map((sel) => box.querySelector(sel)?.getBoundingClientRect().bottom ?? c.top);
      const minY = Math.max(...over) - c.top + EDGE;
      const maxY = c.height - 76;
      if (maxY <= minY) return setSeen(false);
      if (wordBottom < minY || wordTop > maxY) return setSeen(false);

      // Compute free left & right margin space outside the prose column
      const rightSpace = c.right - pr.right - EDGE - GAP;
      const leftSpace = pr.left - c.left - EDGE - GAP;
      const minMarginW = 248;

      const preferLeft = wordCenterX < pageCenterX;
      let side: Place["side"] = "right";
      let width = CARD_W;
      let left = 0;
      let top = 0;
      let maxH = Math.max(200, maxY - minY);

      if (preferLeft && leftSpace >= minMarginW) {
        side = "left";
        width = Math.min(CARD_W, leftSpace);
        left = pr.left - c.left - GAP - width;
        top = Math.min(Math.max(wordTop - 24, minY), Math.max(minY, maxY - 260));
        maxH = Math.max(200, maxY - top);
      } else if (rightSpace >= minMarginW) {
        side = "right";
        width = Math.min(CARD_W, rightSpace);
        left = pr.right - c.left + GAP;
        top = Math.min(Math.max(wordTop - 24, minY), Math.max(minY, maxY - 260));
        maxH = Math.max(200, maxY - top);
      } else if (leftSpace >= minMarginW) {
        side = "left";
        width = Math.min(CARD_W, leftSpace);
        left = pr.left - c.left - GAP - width;
        top = Math.min(Math.max(wordTop - 24, minY), Math.max(minY, maxY - 260));
        maxH = Math.max(200, maxY - top);
      } else {
        // Narrow viewport fallback: clear inline translations below word
        const hasInline = pageEl.classList.contains("annotation-spacing");
        const belowGap = hasInline ? 30 : 12;
        width = Math.min(CARD_W, c.width - EDGE * 2);
        left = Math.min(Math.max(wordCenterX - c.left - width / 2, EDGE), c.width - width - EDGE);
        const belowSpace = maxY - (wordBottom + belowGap);
        if (belowSpace >= 220) {
          side = "below";
          top = wordBottom + belowGap;
          maxH = belowSpace;
        } else {
          side = "above";
          maxH = Math.max(180, wordTop - GAP - minY);
          top = Math.max(minY, wordTop - GAP - Math.min(280, maxH));
        }
      }

      const next: Place = {
        left: Math.round(left),
        top: Math.round(top),
        width: Math.round(width),
        side,
        maxH: Math.floor(maxH),
      };
      setSeen(true);
      setPlace((p) =>
        p && p.left === next.left && p.top === next.top && p.width === next.width && p.side === next.side && p.maxH === next.maxH
          ? p
          : next,
      );
    };

    let raf = 0;
    const later = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };
    measure();
    const sc = scroller.current;
    sc?.addEventListener("scroll", later, { passive: true });
    const ro = new ResizeObserver(later);
    ro.observe(box);
    const settle = window.setTimeout(later, 320);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(settle);
      sc?.removeEventListener("scroll", later);
      ro.disconnect();
    };
  }, [col, page, scroller, a, b, layout]);

  return (
    <div
      className={`wp-float-at milah-margin-float ${place && seen ? "" : "gone"}${passive ? " passive" : ""}`}
      style={place ? { left: place.left, top: place.top, width: place.width } : undefined}
    >
      <motion.div
        ref={dialogRef}
        className={`wp-float milah-margin-card side-${place?.side ?? "right"}`}
        data-tour="panel"
        role={passive ? undefined : "dialog"}
        aria-label={t("Détail du mot", "Word details")}
        style={{ maxHeight: place?.maxH }}
        initial={passive ? false : { opacity: 0, x: place?.side === "left" ? -8 : place?.side === "right" ? 8 : 0, scale: 0.97 }}
        animate={{ opacity: 1, x: 0, scale: 1 }}
        exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.12 } }}
        transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      >
        {children}
      </motion.div>
    </div>
  );
}
