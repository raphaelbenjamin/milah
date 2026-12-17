import test from "node:test";
import assert from "node:assert/strict";
import {
  applyReview,
  buildPinyinTokens,
  formatPinyinNonWord,
  needsPinyinSpaceAfterWord,
  prepare,
  prepareRange,
} from "../src/lib/pinyin.ts";
import {
  buildScrollChunks,
  chunkIndexOfToken,
  computePrefixOffsets,
  estimateChunkHeights,
  visibleChunkRange,
} from "../src/views/reader/virtualScroll.ts";
import {
  lanternWordEligible,
  resolveLanternZStatus,
  resolveOverlappingPositions,
} from "../src/views/reader/lanternTranslate.ts";

function tokens(text) {
  let s = 0;
  return text.split(" ").map((t) => {
    const w = /\p{L}/u.test(t);
    return Object.freeze({ t, w, k: w ? t : "", s, e: (s += t.length) });
  });
}

test("Mandarin tone marks, neutral syllables, traditional forms, custom fixes and contextual 得", () => {
  const input = tokens("西安 女儿 重庆 银行 音乐 。 我 喜欢 喝 茶 。 銀行 裡 有 很 多 人 。 漂亮 他 得 去 跑 得 很 快 还给 我 。");
  const { readings } = prepare(input);
  assert.equal(
    readings.map((r) => r.text).join(" "),
    "xī’ān nǚ’ér chóngqìng yínháng yīnyuè 。 wǒ xǐhuan hē chá 。 yínháng lǐ yǒu hěn duō rén 。 piàoliang tā děi qù pǎo de hěn kuài huángěi wǒ 。",
  );
});

test("syllable dots, punctuation normalization, and spacing around quotes and numbers", () => {
  const input = tokens("我 说 ： “ 你 好 ！ 我 有 3 个 iPhone 手机 。 ”");
  const { readings } = prepare(input);
  const dotted = buildPinyinTokens(input, readings, true);
  const joined = buildPinyinTokens(input, readings, false);
  const render = (toks) =>
    toks.map((tk, i) => tk.t + (tk.w && needsPinyinSpaceAfterWord(toks[i + 1]) ? " " : "")).join("");
  assert.equal(render(dotted), "Wǒ shuō: “nǐ hǎo! Wǒ yǒu 3 gè iPhone shǒu·jī.”");
  assert.equal(render(joined), "Wǒ shuō: “nǐ hǎo! Wǒ yǒu 3 gè iPhone shǒujī.”");
  assert.equal(formatPinyinNonWord("——", input[0]), " — ");
  assert.equal(formatPinyinNonWord("……", input[0]), "… ");
});

test("source vocabulary and UTF-16 offsets survive mixed scripts, homophones and unknown Han", () => {
  const input = tokens("😀 我 是 市 里 的 𠮷 Alice 2026 。");
  const original = structuredClone(input);
  const { readings } = prepare(input);
  assert.equal(readings[2].text, readings[3].text);
  assert.equal(readings[6].uncertain, true);
  assert.equal(readings[6].text, "𠮷");
  assert.equal(readings[7].text, "Alice");
  assert.equal(readings[8].text, "2026");
  const terms = new Map([[input[2].k, 1]]);
  assert.equal(terms.get("是"), 1);
  assert.equal(terms.has(input[3].k), false);
  assert.deepEqual(input, original);
});

test("sparse review applies corrections and transcription notes while leaving untouched tokens intact", () => {
  const input = tokens("还 要 还 钱 。 还 在");
  const { readings, batches } = prepare(input);
  assert.deepEqual(readings.slice(0, 4).map((r) => r.text), ["hái", "yào", "huán", "qián"]);
  assert.ok(batches[0].words.some((w) => w[0] === 5 && w[3][0].includes("huán")));
  const updated = applyReview(readings, [
    [2, []],
    [5, ["huán"]],
    [6, ["zài"], "再"],
  ]);
  assert.equal(updated[0].text, "hái");
  assert.equal(updated[2].uncertain, true);
  assert.equal(updated[2].text, "huán");
  assert.equal(updated[5].text, "huán");
  assert.deepEqual(updated[5].syllables, ["huán"]);
  assert.equal(updated[6].correction, "再");
});

test("long lessons batch up to 260 words with compact inline annotations and zero duplicate targets", () => {
  const input = tokens(Array(120).fill("我 喜欢 喝 茶 。").join(" "));
  const { batches } = prepare(input);
  assert.ok(batches.length >= 2 && batches.length <= 4);
  assert.ok(batches.every((b) => b.words.length <= 260 && b.annotated.includes("⟦") && b.annotated.includes("⟧")));
  assert.deepEqual(
    batches.flatMap((b) => b.words.map((w) => w[0])),
    input.flatMap((t, i) => (t.w ? [i] : [])),
  );
});

test("on-demand prepareRange matches full prepare and virtualScroll windows 4-hour lessons in O(1)", () => {
  const input = tokens(Array(60).fill("我 喜欢 听 有声书 ， 他 得 去 买 东西 ， 跑 得 很 快 。").join(" "));
  const full = prepare(input).readings;
  const slice = prepareRange(input, 200, 420);
  assert.equal(slice.length, 220);
  assert.deepEqual(slice.map((r) => r.text), full.slice(200, 420).map((r) => r.text));

  const chunks = buildScrollChunks(input);
  assert.ok(chunks.length >= 4);
  assert.equal(chunks[0].start, 0);
  assert.equal(chunks.at(-1).end, input.length);
  for (let i = 0; i < input.length; i += 37) {
    const idx = chunkIndexOfToken(chunks, i);
    assert.ok(i >= chunks[idx].start && i < chunks[idx].end);
  }
  const heights = estimateChunkHeights(chunks, { width: 640, fontSize: 18, lineHeight: 2.85, pinyinOnly: true, chineseStudy: false });
  const offsets = computePrefixOffsets(heights);
  const win = visibleChunkRange(offsets, offsets[Math.floor(chunks.length / 2)], 720, 120);
  assert.ok(win.mountEnd - win.mountStart <= 12);
});

test("lantern-translate skips Known/Ignored words and Z cycles New -> Learning -> Known -> Learning", () => {
  assert.equal(lanternWordEligible(0), true);
  assert.equal(lanternWordEligible(1), true);
  assert.equal(lanternWordEligible(2), true);
  assert.equal(lanternWordEligible(3), true);
  assert.equal(lanternWordEligible(4), false);
  assert.equal(lanternWordEligible(5), false);

  assert.equal(resolveLanternZStatus(0), 1);
  assert.equal(resolveLanternZStatus(1), 4);
  assert.equal(resolveLanternZStatus(2), 4);
  assert.equal(resolveLanternZStatus(3), 4);
  assert.equal(resolveLanternZStatus(4), 1);
  assert.equal(resolveLanternZStatus(5), 1);

  // Non-overlapping previous translations stay; overlapping older translation disappears while newer stays.
  const overlaps = resolveOverlappingPositions([
    { position: 10, priority: 100, left: 0, right: 90, top: 20, bottom: 36 },     // "someone else" (older)
    { position: 20, priority: 200, left: 88, right: 160, top: 20, bottom: 36 },   // "surname" (newer, overlaps 10)
    { position: 30, priority: 150, left: 200, right: 260, top: 20, bottom: 36 },  // far right same line (safe)
    { position: 40, priority: 50, left: 10, right: 120, top: 60, bottom: 76 },    // next line (safe)
  ], 6);
  assert.deepEqual(overlaps, [10]);
});

test("length contrasts, classifiers and erhua keep word boundaries in both reading paths", () => {
  const input = tokens("短 和 长 相反 。 一 个 人 一 张 桌子 。 剪 短 一点儿 。 女儿 长 大 了 。");
  for (const readings of [prepare(input).readings, prepareRange(input, 0, input.length)]) {
    assert.equal(readings.map(r => r.text).join(" "),
      "duǎn hé cháng xiāngfǎn 。 yí ge rén yì zhāng zhuōzi 。 jiǎn duǎn yìdiǎnr 。 nǚ’ér zhǎng dà le 。");
    assert.equal(buildPinyinTokens(input, readings, true)[14].t, "yì·diǎnr");
  }
});

import { sentencePinyin, studyFallback, studySentences } from "../src/views/reader/mandarinRows.ts";

test("sentence tables preserve quotes, order, repeated words and context-specific glosses", () => {
  const input = tokens("比如 ， 朋友 说 ： “ 这 家 店 的 价格 比较 低 。 ” 请 把 声音 放 低 一点儿 。 短 。 短 和 长 相反 。");
  const groups = studySentences(input, 0, input.length);
  assert.deepEqual(groups.map(g => g.source), ["比如，朋友说：“这家店的价格比较低。”", "请把声音放低一点儿。", "短。", "短和长相反。"]);
  assert.deepEqual(groups.flatMap(g => g.words), input.flatMap((tk, i) => tk.w ? [i] : []));
  const { readings } = prepare(input);
  assert.equal(sentencePinyin(input, 0, groups[0].stop, i => readings[i].text),
    "Bǐrú, péngyou shuō: “Zhè jiā diàn de jiàgé bǐjiào dī.”");
  assert.equal(studyFallback(input, 7, "home"), "classifier (businesses)");
  assert.equal(studyFallback(input, 16, "take"), "object marker");
  assert.equal(studyFallback(input, 17, "sound"), "volume");
  assert.equal(studyFallback(tokens("我 回 家"), 2, "home"), "home");
  assert.equal(studyFallback(tokens("一 把 刀"), 1, "classifier"), "classifier");
});

test("table windows keep closing punctuation with the preceding sentence", () => {
  const input = tokens(("他 说 ： “ 你 好 。 ” ".repeat(120)).trim());
  const chunks = buildScrollChunks(input, true);
  assert.ok(chunks.length > 1);
  assert.equal(chunks.reduce((n, c) => n + c.rows, 0), 480);
  assert.ok(chunks.every(c => input[c.end - 1].t === "”"));
  assert.equal(chunks.flatMap(c => studySentences(input, c.start, c.end)).length, 120);
});

import { splitMandarinTimings } from "../src/views/reader/phrase.ts";

test("existing audio timings split only across two separate Han words", () => {
  const input = tokens("这 家 店 价格 很 低");
  const raw = [[0, 2, 0, 0.6], [2, 3, 0.6, 1], [3, 5, 1, 2], [5, 6, 2, 2.5], [6, 7, 2.5, 3]];
  assert.deepEqual(splitMandarinTimings(raw, input), [[0, 1, 0, 0.3], [1, 2, 0.3, 0.6], ...raw.slice(1)]);
  assert.deepEqual(raw[0], [0, 2, 0, 0.6]);
});

test("known Hanzi display is reversible without modifying pronunciation or token identity", () => {
  const input = tokens("我 喜欢 北京 。");
  const { readings } = prepare(input);
  const original = structuredClone(readings);
  const mixed = buildPinyinTokens(input, readings, false, new Set(["喜欢"]));
  assert.deepEqual(mixed.map(t => t.t), ["Wǒ", "喜欢", "běijīng", "."]);
  assert.strictEqual(mixed[1], input[1]);
  assert.equal(buildPinyinTokens(input, readings, true)[1].t, "xǐ·huan");
  assert.deepEqual(readings, original);
});

test("contextual 地 distinguishes adverbial de from ground/place dì and 长得 uses zhǎng de", () => {
  const cases = [
    ["安全 地 吃", "ānquán de chī"],
    ["慢慢 地 走", "mànmàn de zǒu"],
    ["认真 地 看", "rènzhēn de kàn"],
    ["高高兴兴 地 回家", "gāogāoxìngxìng de huíjiā"],
    ["很 好 地 完成", "hěn hǎo de wánchéng"],
    ["慢慢地 走", "mànmànde zǒu"],
    ["地 上 有 水", "dì shàng yǒu shuǐ"],
    ["把 地 打扫 干净", "bǎ dì dǎsǎo gānjìng"],
    ["打扫 地 的 时候", "dǎsǎo dì de shíhou"],
    ["扫 地 。", "sǎo dì 。"],
    ["这 片 地 很 大", "zhè piàn dì hěn dà"],
    ["她 长 得 很 漂亮", "tā zhǎng de hěn piàoliang"],
    ["这 条 路 长 得 很 。", "zhè tiáo lù cháng de hěn 。"],
  ];
  for (const [source, expected] of cases) {
    const input = tokens(source);
    for (const readings of [prepare(input).readings, prepareRange(input, 0, input.length)]) {
      assert.equal(readings.map(r => r.text).join(" "), expected, source);
    }
  }
});
