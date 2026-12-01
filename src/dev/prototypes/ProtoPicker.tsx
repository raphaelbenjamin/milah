import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { RotateCcw } from "lucide-react";
import "./proto-picker.css";

export interface ProtoVariantMeta {
  id: number;
  label: string;
  subtitle: string;
}

interface ProtoPickerProps {
  variants: readonly ProtoVariantMeta[];
  activeId: number;
  onSelect: (id: number) => void;
  onReplay: () => void;
  position?: "bottom" | "top";
}

export function ProtoPicker({
  variants,
  activeId,
  onSelect,
  onReplay,
  position = "bottom",
}: ProtoPickerProps) {
  const navRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const [highlight, setHighlight] = useState<{ x: number; w: number }>({ x: 4, w: 0 });
  const [ready, setReady] = useState(false);
  const [spinning, setSpinning] = useState(false);

  const measure = useCallback(() => {
    const nav = navRef.current;
    const btn = btnRefs.current[activeId];
    if (!nav || !btn) return;
    const navRect = nav.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    setHighlight({
      x: Math.round(btnRect.left - navRect.left),
      w: Math.round(btnRect.width),
    });
  }, [activeId]);

  useLayoutEffect(() => {
    measure();
  }, [measure, variants, position]);

  useEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      measure();
      raf2 = requestAnimationFrame(() => {
        setReady(true);
      });
    });
    const onResize = () => measure();
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.removeEventListener("resize", onResize);
    };
  }, [measure]);

  const triggerReplay = useCallback(() => {
    setSpinning(true);
    onReplay();
    window.setTimeout(() => setSpinning(false), 360);
  }, [onReplay]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const num = Number(e.key);
      if (Number.isInteger(num) && num >= 1 && num <= variants.length) {
        e.preventDefault();
        onSelect(variants[num - 1].id);
        return;
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const idx = variants.findIndex((v) => v.id === activeId);
        if (idx === -1) return;
        const nextIdx = e.key === "ArrowRight" ? (idx + 1) % variants.length : (idx - 1 + variants.length) % variants.length;
        e.preventDefault();
        onSelect(variants[nextIdx].id);
        return;
      }
      if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        triggerReplay();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [variants, activeId, onSelect, triggerReplay]);

  return (
    <nav
      ref={navRef}
      className="proto-picker"
      aria-label="Design directions"
      data-position={position}
      data-ready={ready ? "true" : "false"}
    >
      <div
        className="proto-picker-highlight"
        aria-hidden="true"
        style={{
          width: highlight.w > 0 ? `${highlight.w}px` : undefined,
          transform: `translate3d(${highlight.x}px, 0, 0)`,
        }}
      />
      {variants.map((v, i) => (
        <button
          key={v.id}
          ref={(el) => {
            btnRefs.current[v.id] = el;
          }}
          type="button"
          className="proto-picker-item"
          aria-current={activeId === v.id ? "true" : undefined}
          title={v.subtitle}
          onClick={() => onSelect(v.id)}
        >
          <span className="proto-picker-kbd">{i + 1}</span>
          <span>{v.label}</span>
        </button>
      ))}
      <div className="proto-picker-divider" aria-hidden="true" />
      <button
        type="button"
        className="proto-picker-replay"
        data-spinning={spinning ? "true" : "false"}
        onClick={triggerReplay}
        title="Replay entrance (R)"
      >
        <RotateCcw strokeWidth={1.75} />
        <span>Replay</span>
      </button>
    </nav>
  );
}
