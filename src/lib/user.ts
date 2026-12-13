// Learner profile stored locally in SQLite settings and synced with backups.
// Mirrors keys in src-tauri/src/user.rs.
import { useMemo } from "react";
import { pickCoverImage } from "./covers";
import { useApp } from "./store";

/** Liquid Glass avatar styles (plus custom uploaded photo). */
export type AvatarStyle = "initial" | "glass" | "prism" | "mist" | "photo";

export interface AvatarSpec {
  style: AvatarStyle;
  hue: number;
  seed: number;
}

export interface UserProfile {
  name: string;
  avatar: AvatarSpec;
  /** Square JPEG data URL (empty when no photo is set). */
  photo: string;
  why: string;
  interests: string[];
  /** True before the user sets a name or picks an avatar. */
  empty: boolean;
}

export const NAME_MAX = 32;
export const WHY_MAX = 140;
export const INTEREST_MAX = 30;
export const INTERESTS_MAX = 8;
const PHOTO_SIDE = 256;

const STYLES: AvatarStyle[] = ["initial", "glass", "prism", "mist", "photo"];

const LEGACY_STYLE_MAP: Record<string, AvatarStyle> = {
  dawn: "mist",
  halo: "glass",
  aurora: "prism",
  night: "mist",
};

/** Serene macOS-aligned glass tint hues: Cobalt, Indigo, Sky, Teal, Sage, Amber, Rose, Plum. */
export const HUES = [218, 246, 200, 168, 145, 38, 345, 280];

export const avatarStyles = (): { id: AvatarStyle; label: string }[] => [
  { id: "initial", label: "Monogram" },
  { id: "glass", label: "Glass" },
  { id: "prism", label: "Prism" },
  { id: "mist", label: "Mist" },
];

/** Suggested interests (mirrors `INTERESTS` in user.rs). */
export const interestSuggestions = (): { id: string; label: string }[] => [
  { id: "#cooking", label: "Cooking" },
  { id: "#travel", label: "Travel" },
  { id: "#history", label: "History" },
  { id: "#film", label: "Film and TV" },
  { id: "#music", label: "Music" },
  { id: "#books", label: "Books" },
  { id: "#sport", label: "Sports" },
  { id: "#science", label: "Science" },
  { id: "#nature", label: "Nature" },
  { id: "#art", label: "Art and design" },
  { id: "#tech", label: "Technology" },
  { id: "#news", label: "Current affairs" },
  { id: "#games", label: "Video games" },
  { id: "#work", label: "Work and business" },
  { id: "#philosophy", label: "Philosophy" },
  { id: "#health", label: "Health and wellbeing" },
];

export function interestLabel(id: string): string {
  return interestSuggestions().find((x) => x.id === id)?.label ?? id;
}

export function oneLine(s: string, max: number): string {
  return Array.from(s.replace(/\s+/g, " ").trimStart()).slice(0, max).join("");
}

export function initialOf(name: string): string {
  const s = name.trim();
  if (!s) return "";
  const seg = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter().segment(s)[Symbol.iterator]().next().value?.segment : undefined;
  return (seg ?? Array.from(s)[0]).toLocaleUpperCase();
}

export function hueOf(name: string): number {
  let h = 0;
  for (const c of name.trim().toLowerCase()) h = (Math.imul(h, 31) + c.codePointAt(0)!) | 0;
  return HUES[Math.abs(h) % HUES.length];
}

export function parseAvatar(s: string, name: string): AvatarSpec {
  const [rawStyle, hue, seed] = (s || "").split(":");
  const mapped = LEGACY_STYLE_MAP[rawStyle] ?? rawStyle;
  return {
    style: STYLES.includes(mapped as AvatarStyle) ? (mapped as AvatarStyle) : "initial",
    hue: Number.isFinite(Number(hue)) && hue !== "" ? Number(hue) : hueOf(name),
    seed: Number(seed) || 0,
  };
}

export function avatarString(a: AvatarSpec): string {
  return `${a.style}:${Math.round(a.hue)}:${a.seed}`;
}

export function newSeed(): number {
  return 1 + Math.floor(Math.random() * 1e9);
}

function parseInterests(s: string): string[] {
  try {
    const v = JSON.parse(s || "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, INTERESTS_MAX) : [];
  } catch {
    return [];
  }
}

export function interestsString(list: string[]): string {
  return list.length ? JSON.stringify(list.slice(0, INTERESTS_MAX)) : "";
}

export function userFrom(name: string, avatar: string, photo: string, why = "", interests = ""): UserProfile {
  const spec = parseAvatar(avatar, name);
  if (spec.style === "photo" && !photo) spec.style = "initial";
  return {
    name: name.trim(),
    avatar: spec,
    photo: spec.style === "photo" ? photo : "",
    why: why.trim(),
    interests: parseInterests(interests),
    empty: !name.trim() && !avatar,
  };
}

export function useUser(): UserProfile {
  const name = useApp((s) => s.settings.user_name ?? "");
  const avatar = useApp((s) => s.settings.user_avatar ?? "");
  const photo = useApp((s) => s.settings.user_photo ?? "");
  const why = useApp((s) => s.settings.user_why ?? "");
  const interests = useApp((s) => s.settings.user_interests ?? "");
  return useMemo(() => userFrom(name, avatar, photo, why, interests), [name, avatar, photo, why, interests]);
}

export function useUserName(): string {
  return useApp((s) => (s.settings.user_name ?? "").trim());
}

export async function choosePhoto(): Promise<string | null> {
  const blob = await pickCoverImage();
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error("empty");
    const sx = (img.naturalWidth - side) / 2;
    const sy = img.naturalHeight > img.naturalWidth ? Math.min((img.naturalHeight - side) / 2, img.naturalHeight * 0.12) : 0;
    const out = Math.min(PHOTO_SIDE, side);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = out;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.fillStyle = "#f3f4f6";
    ctx.fillRect(0, 0, out, out);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, sx, sy, side, side, 0, 0, out, out);
    return canvas.toDataURL("image/jpeg", 0.88);
  } catch {
    throw "This image couldn't be read. Try a JPEG or PNG file.";
  } finally {
    URL.revokeObjectURL(url);
  }
}
