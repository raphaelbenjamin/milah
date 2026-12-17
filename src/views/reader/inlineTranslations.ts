import { useCallback, useEffect, useMemo, useRef } from "react";
import { errorText, isNoModel } from "../../lib/api";
import { langStudyFlag } from "../../lib/reading";
import { useApp } from "../../lib/store";
import type { LangCode, Token, WordAnswer } from "../../lib/types";
import { pageWordKey, readPreloadedWord, requestWordPreload, selectionContext } from "./pagePreload";
import { compactWordGloss } from "./wordGloss";

type Pin = { word: string; translation: string; pinnedAt?: number };
type Pins = Record<number, Pin>;

function readPins(saved?: string): Pins {
  if (!saved) return {};
  try {
    const pins = JSON.parse(saved);
    return pins && typeof pins === "object" && !Array.isArray(pins) ? pins : {};
  } catch {
    return {};
  }
}

function visiblePins(saved?: string): Pins {
  return Object.fromEntries(Object.entries(readPins(saved))
    .filter(([, pin]) => typeof pin?.word === "string" && compactWordGloss(pin.translation)));
}

export function useRetainedHoverTranslations(lessonId: number | null, lang?: string) {
  const setting = `lesson_hover_translations_${lessonId}`;
  const saved = useApp((state) => state.settings[setting]);
  const retained = useMemo(() => visiblePins(saved), [saved]);

  const retain = useCallback((token: Token, translation: string) => {
    const state = useApp.getState();
    const activeLang = lang ?? state.settings.lang;
    if (!compactWordGloss(translation) || lessonId === null || state.lessonId !== lessonId ||
        !langStudyFlag(state.settings, "reader_hover_translation", activeLang) ||
        !langStudyFlag(state.settings, "reader_keep_hover_translations", activeLang)) return;
    const latest = readPins(state.settings[setting]);
    const existing = latest[token.s];
    if (existing?.word === token.t && existing.translation === translation) return;
    latest[token.s] = { word: token.t, translation };
    void state.setSetting(setting, JSON.stringify(latest)).catch((error) => state.toast(errorText(error), "error"));
  }, [lessonId, lang, setting]);

  return { retained, retain };
}

export function useInlineTranslations(enabled: boolean, lessonId: number | null) {
  const setting = `lesson_inline_translations_${lessonId}`;
  const saved = useApp((state) => state.settings[setting]);
  const pins = useMemo(() => visiblePins(saved), [saved]);
  const pending = useRef(new Map<number, number>());
  const lastPin = useRef(0);

  useEffect(() => {
    const requests = pending.current;
    return () => requests.clear();
  }, [setting, enabled]);

  const show = useCallback(async (
    lang: LangCode, text: string, tokens: Token[], index: number, prepared: Record<string, WordAnswer> | undefined, localOnly: boolean,
  ) => {
    const token = tokens[index];
    if (!enabled || lessonId === null || !token?.w) return;
    const position = token.s;
    const state = useApp.getState();
    const current = readPins(state.settings[setting]);
    if (current[position]?.word === token.t && compactWordGloss(current[position].translation)) return;
    if (pending.current.has(position)) return;

    const request = Math.max(Date.now(), lastPin.current + 1);
    lastPin.current = request;
    pending.current.set(position, request);
    const { sentence, offset } = selectionContext(text, tokens, index, index);
    const word = token.t.replace(/\s+/g, " ");
    try {
      const ready = prepared?.[pageWordKey(word, sentence, offset)];
      const answer = (compactWordGloss(ready?.translation) ? ready : undefined)
        ?? await readPreloadedWord(lang, word, sentence, offset)
        ?? await readPreloadedWord(lang, word, sentence, undefined)
        ?? await requestWordPreload(lang, word, sentence, {
          localOnly, batchOffset: localOnly && prepared ? offset : undefined, shortGloss: true,
        });
      if (pending.current.get(position) !== request || !compactWordGloss(answer.translation)) return;
      const latest = readPins(useApp.getState().settings[setting]);
      latest[position] = { word: token.t, translation: answer.translation.trim(), pinnedAt: request };
      await state.setSetting(setting, JSON.stringify(latest));
    } catch (error) {
      if (pending.current.get(position) === request && !isNoModel(error)) state.toast(errorText(error), "error");
    } finally {
      if (pending.current.get(position) === request) pending.current.delete(position);
    }
  }, [enabled, lessonId, setting]);

  const hide = useCallback(async (token: Token | undefined) => {
    if (lessonId === null || !token?.w) return;
    const position = token.s;
    pending.current.delete(position);
    const state = useApp.getState();
    const current = readPins(state.settings[setting]);
    if (!(position in current)) return;
    delete current[position];
    await state.setSetting(setting, JSON.stringify(current)).catch((error) => state.toast(errorText(error), "error"));
  }, [lessonId, setting]);

  const toggle = useCallback(async (
    lang: LangCode, text: string, tokens: Token[], index: number, prepared: Record<string, WordAnswer> | undefined, localOnly: boolean,
  ) => {
    const token = tokens[index];
    if (!enabled || lessonId === null || !token?.w) return;
    const position = token.s;
    const state = useApp.getState();
    const current = readPins(state.settings[setting]);
    if (current[position]?.word === token.t && compactWordGloss(current[position].translation)) {
      await hide(token);
      return;
    }
    if (pending.current.delete(position)) return;
    await show(lang, text, tokens, index, prepared, localOnly);
  }, [enabled, lessonId, setting, hide, show]);

  const removeOverlaps = useCallback((page: HTMLElement) => {
    const overlaps = overlappingTranslations(page, pins);
    if (!overlaps.length) return;
    const state = useApp.getState();
    const latest = readPins(state.settings[setting]);
    for (const position of overlaps) delete latest[position];
    void state.setSetting(setting, JSON.stringify(latest)).catch((error) => state.toast(errorText(error), "error"));
  }, [pins, setting]);
  return { pins, show, hide, toggle, removeOverlaps };
}

/** Keep the newest centered annotation in each collision. */
function overlappingTranslations(page: HTMLElement, pins: Pins) {
  const labels = Array.from(page.querySelectorAll<HTMLElement>("[data-inline-position]"), (label) => {
    const position = Number(label.dataset.inlinePosition);
    return { position, time: pins[position]?.pinnedAt ?? 0, box: label.getBoundingClientRect() };
  }).filter(({ box }) => box.width && box.height).sort((a, b) => b.time - a.time);
  const kept: DOMRect[] = [];
  const overlaps: number[] = [];
  for (const { position, box } of labels) {
    if (kept.some((other) => box.left < other.right && box.right > other.left &&
        box.top < other.bottom && box.bottom > other.top)) {
      overlaps.push(position);
    } else {
      kept.push(box);
    }
  }
  return overlaps;
}
