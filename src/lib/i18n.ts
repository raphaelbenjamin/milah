/**
 * Milah uses English for all interface copy, menus, dictionaries, and AI explanations.
 * The `t(_fr, en)` / `pick(...)` helpers remain as lightweight pass-throughs so
 * existing call sites stay intact without an interface language switcher.
 */
import { forPc } from "./platform";

export type UiLang = "en";

export function uiLang(): UiLang {
  return "en";
}

export function isEn(): boolean {
  return true;
}

export function setUiLang(_l?: string) {
  if (typeof document !== "undefined") document.documentElement.lang = "en";
}

/** Interface text in English (adapting "this Mac" on Windows). */
export function t(_fr: string, en: string): string {
  return forPc(en);
}

/** Singular/plural English word helper. */
export function pick(n: number, _frOne: string, _frMany: string, enOne: string, enMany: string): string {
  return n === 1 ? enOne : enMany;
}

/** Formatted count + English noun: count(3, ..., "lesson", "lessons") -> "3 lessons". */
export function count(n: number, frOne: string, frMany: string, enOne: string, enMany: string): string {
  return `${formatNumber(n)} ${pick(n, frOne, frMany, enOne, enMany)}`;
}

/** English locale for dates and numbers (respecting system English variant such as en-GB). */
export function locale(): string {
  const nav = typeof navigator !== "undefined" ? navigator.language : "";
  return nav && nav.toLowerCase().startsWith("en") ? nav : "en-US";
}

export function formatNumber(n: number): string {
  return n.toLocaleString(locale());
}

export function systemUiLang(): UiLang {
  return "en";
}
