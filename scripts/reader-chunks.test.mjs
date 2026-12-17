import assert from "node:assert/strict";
import test from "node:test";
import { playbackParagraph } from "../src/lib/tokenize.ts";
import { chunkSections } from "../src/views/reader/chunkSections.ts";

function tokensFor(pieces) {
  let offset = 0;
  return pieces.map(([t, w]) => {
    const token = { t, w, k: w ? t : "", s: offset, e: offset + t.length };
    offset = token.e;
    return token;
  });
}

function chunkAt(tokens, first, last, from, translation) {
  return {
    text: tokens.slice(first, last).map(({ t }) => t).join(""),
    start: tokens[first].s - from,
    end: tokens[last - 1].e - from,
    translation,
  };
}

test("sentence notes retain source order, punctuation, and audio token indexes", () => {
  const tokens = tokensFor([
    ["🌙\n", false], ["“", false], ["在", true], ["中国", true], ["，", false], ["聊天", true], ["。”", false],
    ["\n", false], ["你", true], ["回答", true], ["。", false],
  ]);
  const from = tokens[1].s;
  const chunks = [
    chunkAt(tokens, 1, 5, from, "in China"),
    chunkAt(tokens, 5, 8, from, "chatting"),
    chunkAt(tokens, 8, 11, from, "you answer"),
  ];
  const sections = chunkSections(chunks, tokens, 1, tokens.length, from);
  assert.deepEqual(sections.map((section) => section.length), [2, 1]);
  assert.deepEqual(sections[0][0].source.map(({ index }) => index), [2, 3]);
  assert.equal(sections[0][0].before[0].text, "“");
  assert.equal(sections[0][0].after[0].text, "，");
  assert.equal(sections[1][0].firstWord, 8);
  const source = sections.flat().flatMap(({ before, source, after }) => [...before, ...source, ...after]);
  assert.equal(source.map(({ text }) => text).join(""), chunks.map(({ text }) => text).join(""));
});

test("an older chunk that crosses a sentence boundary keeps one note", () => {
  const tokens = tokensFor([
    ["好", true], ["。", false], ["你", true], ["说", true], ["。", false], ["再见", true], ["！", false],
  ]);
  const chunks = [
    chunkAt(tokens, 0, 3, 0, "Okay. You"),
    chunkAt(tokens, 3, 5, 0, "say"),
    chunkAt(tokens, 5, 7, 0, "goodbye"),
  ];
  const sections = chunkSections(chunks, tokens, 0, tokens.length, 0);
  assert.deepEqual(sections.map((section) => section.map(({ chunk }) => chunk.translation)), [
    ["Okay. You", "say"], ["goodbye"],
  ]);
});

test("the paragraph highlight follows the current word across Hebrew paragraphs and page boundaries", () => {
  const tokens = tokensFor([
    ["שלום", true], [" ", false], ["עולם", true], [".\n\n", false],
    ["יום", true], [" ", false], ["טוב", true], [".", false],
  ]);
  assert.deepEqual(playbackParagraph(tokens, 2, 0, tokens.length), [0, 3]);
  assert.deepEqual(playbackParagraph(tokens, 4, 0, tokens.length), [4, 8]);
  assert.deepEqual(playbackParagraph(tokens, 2, 1, 3), [1, 3]);
  assert.equal(playbackParagraph(tokens, 3, 0, tokens.length), undefined);
  assert.equal(playbackParagraph(tokens, 4, 0, 3), undefined);
});

test("playback finishes the last visible line before advancing a screenful", async () => {
  const { playbackScrollTarget, FOLLOW_LANDING_RATIO } = await import("../src/views/reader/readerScroll.ts");
  const viewport = { top: 100, bottom: 700, height: 600 };
  assert.equal(playbackScrollTarget({ top: 105, bottom: 130 }, viewport, 600, 1800, false), undefined);
  assert.equal(playbackScrollTarget({ top: 610, bottom: 640 }, viewport, 600, 1800, false), undefined);
  assert.equal(playbackScrollTarget({ top: 675, bottom: 698 }, viewport, 600, 1800, false), undefined);
  assert.equal(playbackScrollTarget({ top: 677, bottom: 700 }, viewport, 600, 1800, false), undefined);
  // Lands active line center (727.5) at viewport.top + height * 0.165 (199): 600 + 727.5 - 199 = 1128.5
  assert.equal(playbackScrollTarget({ top: 716, bottom: 739 }, viewport, 600, 1800, false), 600 + 727.5 - (100 + 600 * FOLLOW_LANDING_RATIO));
  assert.equal(playbackScrollTarget({ top: 116, bottom: 139 }, viewport, 1200, 1800, false), undefined);
  assert.equal(playbackScrollTarget({ top: 40, bottom: 65 }, viewport, 600, 1800, true), 600 + 52.5 - (100 + 600 * FOLLOW_LANDING_RATIO));
  assert.equal(playbackScrollTarget({ top: 716, bottom: 739 }, viewport, 1800, 1800, false), undefined);
});

test("study navigation starts at the clicked token and skips known and ignored words", async () => {
  const { nextStudyWord } = await import("../src/views/reader/studyNavigation.ts");
  const tokens = tokensFor([
    ["earlier", true], ["known", true], ["clicked", true], [" ", false], ["ignored", true],
    ["learning", true], ["new", true], ["outside", true],
  ]);
  const terms = { known: { status: 4 }, clicked: { status: 4 }, ignored: { status: 5 }, learning: { status: 2 } };
  const original = structuredClone(terms);
  assert.equal(nextStudyWord(tokens, terms, 0, 7, 2, 1), 5);
  assert.equal(nextStudyWord(tokens, terms, 0, 7, 5, 1), 6);
  assert.equal(nextStudyWord(tokens, terms, 0, 7, 6, 1), undefined);
  assert.equal(nextStudyWord(tokens, terms, 0, 7, 6, -1), 5);
  assert.equal(nextStudyWord(tokens, terms, 0, 7, 5, -1), 0);
  assert.equal(nextStudyWord(tokens, terms, 2, 7, undefined, 1), 5);
  assert.deepEqual(terms, original);
});
