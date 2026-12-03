import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../../components/Icon";
import { t } from "../../lib/i18n";
import type { TimelineEvent } from "../../lib/types";

export interface TimelineAnchor {
  token: number;
  event: TimelineEvent;
}

interface Marker {
  top: number;
  events: TimelineEvent[];
}

function MarginMarker({ marker, rtl }: { marker: Marker; rtl: boolean }) {
  const id = useId();
  const bubble = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<DOMRect>();
  useLayoutEffect(() => {
    if (!anchor || !bubble.current) return;
    const element = bubble.current;
    const left = rtl ? anchor.left - element.offsetWidth - 8 : anchor.right + 8;
    element.style.left = `${Math.max(8, Math.min(left, window.innerWidth - element.offsetWidth - 8))}px`;
    element.style.top = `${Math.max(8, Math.min(anchor.top - 3, window.innerHeight - element.offsetHeight - 8))}px`;
    const close = () => setAnchor(undefined);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [anchor]);

  return <>
    <button type="button" className="timeline-margin-marker" style={{ top: marker.top }}
      aria-label={t("Aperçu de l’événement", "Preview event")}
      aria-describedby={anchor ? id : undefined}
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") setAnchor(event.currentTarget.getBoundingClientRect());
      }}
      onPointerLeave={() => setAnchor(undefined)}
      onFocus={(event) => {
        if (event.currentTarget.matches(":focus-visible")) setAnchor(event.currentTarget.getBoundingClientRect());
      }}
      onClick={(event) => setAnchor(event.currentTarget.getBoundingClientRect())}
      onBlur={() => setAnchor(undefined)}
      onKeyDown={(event) => {
        if (event.key === "Escape" && anchor) {
          event.preventDefault();
          setAnchor(undefined);
        }
      }}
    >
      <Icon name="info" size={13} />
    </button>
    {anchor && createPortal(
      <div id={id} ref={bubble} role="tooltip" className="timeline-margin-bubble">
        {marker.events.map((event) => (
          <div key={event.start}>
            <strong>{event.text}</strong>
            <p>{event.blurb}</p>
          </div>
        ))}
      </div>,
      document.body,
    )}
  </>;
}

export function TimelineMargin({ anchors, layout, rtl }: { anchors: TimelineAnchor[]; layout: string; rtl: boolean }) {
  const layer = useRef<HTMLDivElement>(null);
  const [markers, setMarkers] = useState<Marker[]>([]);

  useLayoutEffect(() => {
    const page = layer.current?.parentElement;
    if (!page) return;
    const place = () => {
      const top = page.getBoundingClientRect().top;
      const next: Marker[] = [];
      for (const { token, event } of anchors) {
        const word = page.querySelector(`[data-i="${token}"]`)?.getClientRects()[0];
        if (!word) continue;
        const y = Math.max(0, Math.round(word.top + word.height / 2 - top - 8));
        const previous = next.at(-1);
        if (previous && y - previous.top < 16) previous.events.push(event);
        else next.push({ top: y, events: [event] });
      }
      setMarkers(next);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(page);
    document.fonts?.addEventListener("loadingdone", place);
    return () => {
      observer.disconnect();
      document.fonts?.removeEventListener("loadingdone", place);
    };
  }, [anchors, layout]);

  return <div ref={layer} className="timeline-margin">
    {markers.map((marker) => <MarginMarker key={marker.events[0].start} marker={marker} rtl={rtl} />)}
  </div>;
}
