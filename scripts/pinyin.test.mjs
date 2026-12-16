import test from "node:test";
import assert from "node:assert/strict";
import { prepare, applyReview } from "../src/lib/pinyin.ts";

function tokens(text) {
  let s = 0;
  return text.split(" ").map(t => {
    const w = /\p{L}/u.test(t);
    return Object.freeze({ t, w, k: w ? t : "", s, e: s += t.length });
  });
}

test("Mandarin tone marks, neutral syllables, traditional forms and syllable boundaries", () => {
  const input = tokens("西安 女儿 重庆 银行 音乐 。 我 喜欢 喝 茶 。 銀行 裡 有 很 多 人 。");
  assert.equal(prepare(input).readings.map(r => r.text).join(" "),
    "xī’ān nǚ’ér chóngqìng yínháng yīnyuè 。 wǒ xǐhuan hē chá 。 yínháng lǐ yǒu hěn duō rén 。");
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

test("review binds a gloss and correction to one occurrence and preserves uncertain readings", () => {
  const { readings, batches } = prepare(tokens("还 要 还 钱 。 还"));
  assert.deepEqual(readings.slice(0, 4).map(r => r.text), ["hái", "yào", "huán", "qián"]);
  assert.ok(batches[0].words.at(-1)[2][0].includes("huán"));
  applyReview(readings, [[0, "还", ["hái"], "still"], [2, "还", [], ""], [5, "还", ["huán"], "return"]]);
  assert.equal(readings[0].gloss, "still");
  assert.deepEqual(readings[2], { text: "huán", uncertain: true });
  assert.deepEqual(readings[5], { text: "huán", gloss: "return" });
});

test("long lessons retain context across batches without duplicating targets", () => {
  const input = tokens(Array(90).fill("我 喜欢 喝 茶 。").join(" "));
  const { batches } = prepare(input);
  assert.ok(batches.length > 1);
  assert.ok(batches.every(b => b.words.length <= 48 && b.context.includes("⟦")));
  assert.deepEqual(batches.flatMap(b => b.words.map(w => w[0])), input.flatMap((t, i) => t.w ? [i] : []));
});
