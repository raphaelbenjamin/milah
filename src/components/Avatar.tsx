import { AnimatePresence, motion } from "motion/react";
import { useId, useMemo, type ReactNode } from "react";
import { avatarString, initialOf, useUser, type AvatarSpec } from "../lib/user";
import { hsl } from "./Cover";

/* Liquid Glass profile avatars: Monogram, Glass, Prism, Mist, or custom photo.
   Rendered inside a 100×100 viewBox and clipped circularly by CSS. */

const S = 100;

function silhouette(color: string, opacity = 1): ReactNode {
  return (
    <g fill={color} opacity={opacity}>
      <circle cx="50" cy="40" r="14" />
      <path d="M23 84c3-14.5 13.5-23 27-23s24 8.5 27 23z" />
    </g>
  );
}

function glassRim(id: string): ReactNode {
  const rimId = `${id}-rim`;
  return (
    <>
      <defs>
        <linearGradient id={rimId} x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.62" />
          <stop offset="0.45" stopColor="#ffffff" stopOpacity="0.12" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0.34" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="50" r="48.5" fill="none" stroke={`url(#${rimId})`} strokeWidth="1.8" />
    </>
  );
}

function art(a: AvatarSpec, name: string, id: string): ReactNode {
  const h = a.hue;
  const u = (n: string) => `${id}-${n}`;
  const url = (n: string) => `url(#${id}-${n})`;

  switch (a.style) {
    case "glass": {
      return (
        <>
          <defs>
            <linearGradient id={u("bg")} x1="0.15" y1="0" x2="0.85" y2="1">
              <stop offset="0" stopColor={hsl(h - 8, 52, 74)} />
              <stop offset="0.52" stopColor={hsl(h, 48, 52)} />
              <stop offset="1" stopColor={hsl(h + 14, 56, 32)} />
            </linearGradient>
            <radialGradient id={u("lens")} cx="0.34" cy="0.26" r="0.65">
              <stop offset="0" stopColor="#ffffff" stopOpacity="0.72" />
              <stop offset="0.42" stopColor={hsl(h - 14, 72, 86)} stopOpacity="0.28" />
              <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>
            <radialGradient id={u("caustic")} cx="0.72" cy="0.78" r="0.5">
              <stop offset="0" stopColor={hsl(h + 26, 84, 82)} stopOpacity="0.48" />
              <stop offset="1" stopColor={hsl(h + 26, 84, 82)} stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width={S} height={S} fill={url("bg")} />
          <circle cx="50" cy="50" r="46" fill={url("caustic")} />
          <circle cx="50" cy="50" r="30" fill="#ffffff" fillOpacity="0.14" stroke="#ffffff" strokeOpacity="0.38" strokeWidth="1.2" />
          <ellipse cx="42" cy="30" rx="22" ry="12" transform="rotate(-18 42 30)" fill={url("lens")} />
          {glassRim(id)}
        </>
      );
    }

    case "prism": {
      return (
        <>
          <defs>
            <linearGradient id={u("bg")} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={hsl(h - 16, 46, 68)} />
              <stop offset="0.55" stopColor={hsl(h, 52, 46)} />
              <stop offset="1" stopColor={hsl(h + 22, 54, 28)} />
            </linearGradient>
            <linearGradient id={u("facetA")} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#ffffff" stopOpacity="0.44" />
              <stop offset="1" stopColor="#ffffff" stopOpacity="0.04" />
            </linearGradient>
            <linearGradient id={u("facetB")} x1="1" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={hsl(h + 32, 82, 84)} stopOpacity="0.42" />
              <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect width={S} height={S} fill={url("bg")} />
          <path d="M-8,68 L58,-8 L108,32 L42,108 Z" fill={url("facetA")} />
          <path d="M22,106 L82,16 L112,72 L52,114 Z" fill={url("facetB")} />
          <line x1="22" y1="106" x2="82" y2="16" stroke="#ffffff" strokeOpacity="0.32" strokeWidth="1" />
          {glassRim(id)}
        </>
      );
    }

    case "mist": {
      return (
        <>
          <defs>
            <radialGradient id={u("bg")} cx="0.3" cy="0.24" r="0.88">
              <stop offset="0" stopColor={hsl(h - 10, 56, 82)} />
              <stop offset="0.5" stopColor={hsl(h, 44, 58)} />
              <stop offset="1" stopColor={hsl(h + 12, 48, 36)} />
            </radialGradient>
            <radialGradient id={u("veil")} cx="0.68" cy="0.72" r="0.58">
              <stop offset="0" stopColor={hsl(h + 28, 72, 86)} stopOpacity="0.52" />
              <stop offset="1" stopColor={hsl(h + 28, 72, 86)} stopOpacity="0" />
            </radialGradient>
            <linearGradient id={u("gloss")} x1="0.2" y1="0" x2="0.6" y2="0.55">
              <stop offset="0" stopColor="#ffffff" stopOpacity="0.48" />
              <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect width={S} height={S} fill={url("bg")} />
          <rect width={S} height={S} fill={url("veil")} />
          <ellipse cx="48" cy="24" rx="34" ry="18" fill={url("gloss")} />
          {glassRim(id)}
        </>
      );
    }

    default: {
      const letter = initialOf(name);
      return (
        <>
          <defs>
            <linearGradient id={u("bg")} x1="0.15" y1="0" x2="0.85" y2="1">
              <stop offset="0" stopColor={hsl(h - 6, 56, 66)} />
              <stop offset="0.55" stopColor={hsl(h, 52, 48)} />
              <stop offset="1" stopColor={hsl(h + 10, 54, 34)} />
            </linearGradient>
            <radialGradient id={u("shine")} cx="0.32" cy="0.18" r="0.66">
              <stop offset="0" stopColor="#ffffff" stopOpacity="0.46" />
              <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width={S} height={S} fill={url("bg")} />
          <rect width={S} height={S} fill={url("shine")} />
          {letter ? (
            <text
              x="50"
              y="52"
              textAnchor="middle"
              dominantBaseline="central"
              style={{ fontFamily: "var(--milah-font, -apple-system, BlinkMacSystemFont, sans-serif)" }}
              fontWeight={600}
              fontSize={letter.length > 1 || /\p{Extended_Pictographic}/u.test(letter) ? 40 : 48}
              fill="#ffffff"
              fillOpacity="0.95"
            >
              {letter}
            </text>
          ) : (
            silhouette("#ffffff", 0.9)
          )}
          {glassRim(id)}
        </>
      );
    }
  }
}

export function AvatarArt({ spec, name, photo }: { spec: AvatarSpec; name: string; photo?: string }) {
  const id = `av${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const body = useMemo(() => (spec.style === "photo" ? null : art(spec, name, id)), [spec, name, id]);
  if (spec.style === "photo" && photo) return <img className="avatar-img" src={photo} alt="" draggable={false} />;
  return (
    <svg className="avatar-svg" viewBox={`0 0 ${S} ${S}`} aria-hidden="true">
      {body}
    </svg>
  );
}

export function Avatar({
  size = 32,
  spec,
  name,
  photo,
  empty,
  className = "",
}: {
  size?: number;
  spec?: AvatarSpec;
  name?: string;
  photo?: string;
  empty?: boolean;
  className?: string;
}) {
  const me = useUser();
  const own = !spec;
  const a = spec ?? me.avatar;
  const n = name ?? me.name;
  const p = photo ?? me.photo;
  const blank = empty ?? (own && me.empty);
  const key = blank ? "empty" : a.style === "photo" ? `photo:${p.length}:${p.slice(-24)}` : `${avatarString(a)}:${a.style === "initial" ? initialOf(n) : ""}`;
  return (
    <span className={`avatar ${blank ? "avatar-blank" : ""} ${className}`} style={{ width: size, height: size }}>
      <AnimatePresence initial={false}>
        <motion.span key={key} className="avatar-face" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
          {blank ? (
            <svg className="avatar-svg" viewBox={`0 0 ${S} ${S}`} aria-hidden="true">
              {silhouette("currentColor", 0.55)}
            </svg>
          ) : (
            <AvatarArt spec={a} name={n} photo={p} />
          )}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
