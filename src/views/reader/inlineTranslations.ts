import { useCallback, useEffect, useMemo, useRef } from "react";
import { api, errorText, isNoModel } from "../../lib/api";
import { useApp } from "../../lib/store";
import type { LangCode, Token, WordAnswer } from "../../lib/types";
import { pageWordKey, readPreloadedWord, requestWordPreload, selectionContext } from "./pagePreload";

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

export function useRetainedHoverTranslations(lessonId: number | null, messageId?: number) {
  const setting = messageId === undefined ? `lesson_hover_translations_${lessonId}` : `chat_hover_translations_${messageId}`;
  const saved = useApp((state) => state.settings[setting]);
  const retained = useMemo(() => readPins(saved), [saved]);

  const retain = useCallback((token: Token, translation: string) => {
    const state = useApp.getState();
    if ((messageId === undefined && (lessonId === null || state.lessonId !== lessonId)) || state.settings.reader_hover_translation !== "1" ||
        state.settings.reader_keep_hover_translations !== "1") return;
    const latest = readPins(state.settings[setting]);
    const existing = latest[token.s];
    if (existing?.word === token.t && existing.translation === translation) return;
    latest[token.s] = { word: token.t, translation };
    void state.setSetting(setting, JSON.stringify(latest)).catch((error) => state.toast(errorText(error), "error"));
  }, [lessonId, messageId, setting]);

  return { retained, retain };
}

export function useInlineTranslations(enabled: boolean, lessonId: number | null, messageId?: number) {
  const setting = messageId === undefined ? `lesson_inline_translations_${lessonId}` : `chat_inline_translations_${messageId}`;
  const saved = useApp((state) => state.settings[setting]);
  const pins = useMemo(() => readPins(saved), [saved]);
  const pending = useRef(new Map<number, number>());
  const lastPin = useRef(0);

  useEffect(() => {
    const requests = pending.current;
    return () => requests.clear();
  }, [setting, enabled]);

  const toggle = useCallback(async (
    lang: LangCode, text: string, tokens: Token[], index: number, prepared: Record<string, WordAnswer> | undefined, localOnly: boolean,
  ) => {
    const token = tokens[index];
    if (!enabled || (lessonId === null && messageId === undefined) || !token?.w) return;
    const position = token.s;
    const state = useApp.getState();
    const current = readPins(state.settings[setting]);
    if (current[position]?.word === token.t) {
      delete current[position];
      await state.setSetting(setting, JSON.stringify(current)).catch((error) => state.toast(errorText(error), "error"));
      return;
    }
    if (pending.current.delete(position)) return;

    const request = Math.max(Date.now(), lastPin.current + 1);
    lastPin.current = request;
    pending.current.set(position, request);
    const { sentence, offset } = selectionContext(text, tokens, index, index);
    const word = token.t.replace(/\s+/g, " ");
    try {
      const lookup = () => requestWordPreload(lang, word, sentence, {
        localOnly, batchOffset: localOnly && prepared ? offset : undefined,
      });
      const answer = prepared?.[pageWordKey(word, sentence, offset)]
        ?? await readPreloadedWord(lang, word, sentence, localOnly && prepared ? offset : undefined)
        ?? (messageId === undefined ? await lookup() : await lookup().catch(() => undefined));
      if (pending.current.get(position) !== request) return;
      let translation = answer?.translation.trim();
      if (!translation && messageId !== undefined) {
        const dict = await api().dictLookup(lang, word, sentence.slice(offset + word.length).trim());
        if (!dict.breakdown) translation = dict.entries[0]?.glosses.find(Boolean);
      }
      if (!translation || pending.current.get(position) !== request) return;
      const latest = readPins(useApp.getState().settings[setting]);
      latest[position] = { word: token.t, translation, pinnedAt: request };
      await state.setSetting(setting, JSON.stringify(latest));
    } catch (error) {
      if (pending.current.get(position) === request && !isNoModel(error)) state.toast(errorText(error), "error");
    } finally {
      if (pending.current.get(position) === request) pending.current.delete(position);
    }
  }, [enabled, lessonId, messageId, setting]);

  const removeOverlaps = useCallback((page: HTMLElement) => {
    const overlaps = overlappingTranslations(page, pins);
    if (!overlaps.length) return;
    const state = useApp.getState();
    const latest = readPins(state.settings[setting]);
    for (const position of overlaps) delete latest[position];
    void state.setSetting(setting, JSON.stringify(latest)).catch((error) => state.toast(errorText(error), "error"));
  }, [pins, setting]);
  return { pins, toggle, removeOverlaps };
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
