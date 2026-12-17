import { addDict, addTraditionalDict, customPinyin, pinyin } from "pinyin-pro";
import modern from "@pinyin-pro/data/modern";
import traditional from "@pinyin-pro/data/traditional";
import type { Token } from "./types";
import {
  spellSyllables,
  type Batch,
  type PinyinTarget,
  type Reading,
} from "./pinyinFormat.ts";

export type { Batch, PinyinTarget, Reading, Review, ReviewRow } from "./pinyinFormat.ts";
export {
  applyReview,
  buildPinyinTokens,
  capitalizePinyin,
  formatPinyinNonWord,
  formatReadingText,
  needsPinyinSpaceAfterWord,
  normalizePinyinPunctuation,
  spellSyllables,
} from "./pinyinFormat.ts";

addTraditionalDict(traditional);
addDict(modern);
customPinyin({
  相反: "xiāng fǎn",
  还钱: "huán qián",
  还债: "huán zhài",
  还书: "huán shū",
  还给: "huán gěi",
  还回去: "huán huí qù",
  归还: "guī huán",
  退还: "tuì huán",
  还要: "hái yào",
  多少: "duō shao",
  多少钱: "duō shao qián",
  漂亮: "piào liang",
  喜欢: "xǐ huan",
  听得懂: "tīng de dǒng",
  看得懂: "kàn de dǒng",
  看得见: "kàn de jiàn",
  听得见: "tīng de jiàn",
  来得及: "lái de jí",
  记得住: "jì de zhù",
});

const DE_MODAL_PREV = new Set([
  "我", "你", "他", "她", "它", "我们", "你们", "他们", "她们", "咱们", "大家", "自己",
  "都", "就", "也", "还", "总", "只", "真", "可", "才", "必须", "一定", "大概", "可能",
  "明天", "今天", "现在", "一会儿", "马上", "先", "又", "还是", "恐怕", "至少",
]);
const DE_MODAL_NEXT = new Set([
  "去", "来", "做", "看", "说", "买", "吃", "喝", "走", "等", "找", "问", "想", "学",
  "写", "读", "听", "用", "把", "给", "先", "再", "快", "赶快", "赶紧", "好好", "花",
  "用", "要", "靠", "带", "拿", "穿", "住", "工作", "努力", "小心", "注意", "准备",
]);
const DE_COMPLEMENT_NEXT = new Set([
  "很", "太", "真", "非常", "挺", "更", "越", "好", "快", "慢", "多", "少", "高", "低",
  "大", "小", "远", "近", "早", "晚", "清", "清楚", "对", "错", "不", "懂", "见", "到",
  "住", "起", "下", "上", "出", "进", "开", "完", "了", "着", "过来", "过去", "下去", "起来",
]);

function stripTone(syllable: string): string {
  return syllable.normalize("NFD").replace(/[\u0300\u0301\u0304\u030c]/g, "").normalize("NFC");
}

function alternatives(first: string, others: string[]): string[] {
  // Neutral tone can depend on context. Keep the umlaut in ü.
  const choices = new Set([first, ...others]);
  for (const part of [...choices]) choices.add(stripTone(part));
  return [...choices];
}

const DI_NOUN_PREV = new Set([
  "在", "从", "從", "到", "离", "離", "向", "往", "朝", "对", "對", "把", "被", "将", "將",
  "让", "讓", "给", "給", "扫", "掃", "打扫", "打掃", "拖", "擦", "洗", "种", "種", "耕", "犁",
  "占", "佔", "倒", "落", "掉", "坐", "躺", "跪", "趴", "踩", "踏", "贴", "貼", "接", "圈",
  "买", "買", "卖", "賣", "租", "分", "批", "拿", "拍", "找", "有", "没", "沒", "没有", "沒有",
  "是", "成", "为", "為", "变", "變", "留", "过", "過", "去", "来", "來", "回", "进", "進", "出",
  "一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "两", "兩", "几", "幾",
  "这", "這", "那", "每", "各", "全", "满", "滿", "半", "多", "很多", "不少", "多少",
  "片", "块", "塊", "亩", "畝", "寸", "尺", "处", "處", "方", "的", "之",
  "土", "田", "草", "沙", "泥", "雪", "冰", "空", "平", "荒", "绿", "綠", "林", "山", "盆", "谷",
  "湿", "濕", "本", "外", "内", "內", "当", "當", "原", "实", "實", "异", "異", "故", "旧", "舊",
  "新", "圣", "聖", "宝", "寶", "福", "险", "險", "绝", "絕", "死", "墓", "坟", "墳", "工", "场", "場",
  "营", "營", "基", "驻", "駐", "阵", "陣", "战", "戰", "禁", "领", "領", "属", "屬",
  "目的", "所在", "发源", "根据", "发祥", "殖民",
]);
const DI_NOUN_NEXT = new Set([
  "上", "下", "里", "裡", "面", "边", "邊", "旁", "中", "板", "的", "之",
  "方", "区", "區", "点", "點", "址", "球", "图", "圖", "铁", "鐵", "震", "位", "狱", "獄",
  "盘", "盤", "带", "帶", "势", "勢", "形", "理", "质", "質", "税", "稅", "租", "主", "道",
  "摊", "攤", "毯", "砖", "磚", "暖", "窖", "库", "庫", "沟", "溝", "洞", "基", "标", "標",
  "层", "層", "壳", "殼", "心", "表", "步",
]);
const DI_DEGREE_PREV = new Set(["很", "太", "真", "挺", "更", "最", "越", "非常", "十分", "特别", "特別", "比较", "比較", "不"]);
const ZHANG_DE_DIRECT = new Set([
  "像", "高", "矮", "胖", "瘦", "大", "小", "帅", "帥", "美", "漂亮", "好看", "难看", "難看",
  "可爱", "可愛", "结实", "結實", "壮", "壯", "快", "慢", "好", "不错", "不錯", "一样", "一樣",
]);
const ZHANG_DE_DEGREE = new Set(["很", "太", "真", "非常", "挺", "比较", "比較", "特别", "特別", "十分", "更", "最", "越来越", "越來越"]);

function isReduplicatedAdverbStem(stem: string): boolean {
  const chars = Array.from(stem);
  if (chars.length === 2) return chars[0] === chars[1];
  if (chars.length === 3) return chars[1] === chars[2] && chars[0] !== chars[1];
  if (chars.length === 4) return chars[0] === chars[1] && chars[2] === chars[3];
  return false;
}

function contextualDi(tokens: Token[], index: number): string | null {
  const prev = tokens[index - 1]?.w ? tokens[index - 1].t : "";
  const next = tokens[index + 1]?.w ? tokens[index + 1].t : "";
  if (!prev) return null;
  if (!next) return isReduplicatedAdverbStem(prev) ? "de" : null;
  if (!HAN_RE.test(next) || DI_NOUN_NEXT.has(next) || DI_NOUN_PREV.has(prev)) return null;
  const prevLen = Array.from(prev).length;
  if (prevLen >= 2 && HAN_RE.test(prev)) return "de";
  const prev2 = tokens[index - 2]?.w ? tokens[index - 2].t : "";
  if (prevLen === 1 && HAN_RE.test(prev) && DI_DEGREE_PREV.has(prev2)) return "de";
  return null;
}

function isZhangDeComplement(tokens: Token[], afterDeIndex: number): boolean {
  const first = tokens[afterDeIndex]?.w ? tokens[afterDeIndex].t : "";
  if (!first) return false;
  if (ZHANG_DE_DIRECT.has(first)) return true;
  if (ZHANG_DE_DEGREE.has(first)) {
    const second = tokens[afterDeIndex + 1]?.w ? tokens[afterDeIndex + 1].t : "";
    return !!second && HAN_RE.test(second);
  }
  return false;
}

function contextualDe(tokens: Token[], index: number): string | null {
  const prev = tokens[index - 1]?.w ? tokens[index - 1].t : "";
  const next = tokens[index + 1]?.w ? tokens[index + 1].t : "";
  if (!next) return null;
  if (DE_MODAL_PREV.has(prev) && DE_MODAL_NEXT.has(next)) return "děi";
  if (prev && !DE_MODAL_PREV.has(prev) && (DE_COMPLEMENT_NEXT.has(next) || /^[很太真挺更越不]/.test(next))) {
    return "de";
  }
  return null;
}

const HAN_RE = /\p{Script=Han}/u;
const BLOCK_MAX_TOKENS = 420;
const BATCH_MIN_WORDS = 180;
const BATCH_MAX_WORDS = 260;
const BATCH_MAX_TOKENS = 600;
const CONTEXT_PAD_TOKENS = 16;

function computeBlock(tokens: Token[], blockStart: number, blockEnd: number, targetStart: number, targetEnd: number, out: Reading[], targetByIndex?: Map<number, PinyinTarget>) {
  let text = "";
  for (let i = blockStart; i < blockEnd; i++) text += tokens[i].t;
  const chars = pinyin(text, { type: "all", traditional: true, segmentit: 2 });

  let offset = 0;
  for (let i = blockStart; i < blockEnd; i++) {
    const { t, w } = tokens[i];
    const length = Array.from(t).length;
    const slice = chars.slice(offset, offset + length);
    offset += length;
    if (i < targetStart || i >= targetEnd) continue;

    if (!w || !HAN_RE.test(t)) {
      out[i - targetStart] = { text: t };
      continue;
    }

    if (slice.map((c) => c.origin).join("") !== t || slice.some((c) => !c.isZh)) {
      out[i - targetStart] = { text: t, uncertain: true };
      continue;
    }

    const syllables = slice.map((c) => c.pinyin);
    if (t === "得" && syllables.length === 1) {
      const refined = contextualDe(tokens, i);
      if (refined) syllables[0] = refined;
    }
    if (t === "地" && syllables.length === 1) {
      const refined = contextualDi(tokens, i);
      if (refined) syllables[0] = refined;
    } else if (syllables.length >= 3 && t.endsWith("地") && isReduplicatedAdverbStem(t.slice(0, -1))) {
      syllables[syllables.length - 1] = "de";
    }
    if (/^[长長]$/.test(t) && tokens[i + 1]?.t === "得" && isZhangDeComplement(tokens, i + 2)) {
      syllables[0] = "zhǎng";
    } else if (/^[长長]得$/.test(t) && isZhangDeComplement(tokens, i + 1)) {
      syllables[0] = "zhǎng";
      syllables[1] = "de";
    }
    // A length contrast disambiguates 长 even when the phrase dictionary prefers zhǎng.
    if (/^[长長]$/.test(t) && (
      (tokens[i - 2]?.t === "短" && /^(和|与|與|或|跟)$/.test(tokens[i - 1]?.t)) ||
      (tokens[i + 2]?.t === "短" && /^(和|与|與|或|跟)$/.test(tokens[i + 1]?.t))
    )) syllables[0] = "cháng";
    if (/^(一点|一點|一会|一會|哪|这|這|那)[儿兒]$/.test(t)) syllables[syllables.length - 1] = "r";
    if (/^[个個]$/.test(t) && tokens[i - 1]?.t === "一") syllables[0] = "ge";
    const joined = spellSyllables(syllables, false);
    out[i - targetStart] = { text: joined, syllables };
    if (targetByIndex) {
      targetByIndex.set(i, [i, t, joined, slice.map((c) => alternatives(c.pinyin, c.polyphonic))]);
    }
  }
}

/**
 * Fast on-demand pinyin conversion for a slice of tokens [start, end) with
 * surrounding context for accurate segmentation. Returns ONLY readings (no AI
 * batch metadata) so chunk preparation takes ~1ms with tiny postMessage payloads.
 */
export function prepareRange(tokens: Token[], start: number, end: number): Reading[] {
  const safeStart = Math.max(0, start);
  const safeEnd = Math.min(tokens.length, end);
  if (safeEnd <= safeStart) return [];
  const readings: Reading[] = new Array(safeEnd - safeStart);
  const pad = 12;

  for (let pos = safeStart; pos < safeEnd;) {
    let chunkEnd = Math.min(safeEnd, pos + BLOCK_MAX_TOKENS);
    if (chunkEnd < safeEnd) {
      let split = chunkEnd;
      while (split > pos + BLOCK_MAX_TOKENS * 0.6 && !/[。！？\n]/.test(tokens[split - 1].t)) {
        split--;
      }
      if (split > pos + BLOCK_MAX_TOKENS * 0.6) chunkEnd = split;
    }
    const blockStart = Math.max(0, pos - pad);
    const blockEnd = Math.min(tokens.length, chunkEnd + pad);
    const sliceOut: Reading[] = new Array(chunkEnd - pos);
    computeBlock(tokens, blockStart, blockEnd, pos, chunkEnd, sliceOut);
    for (let i = 0; i < sliceOut.length; i++) readings[pos - safeStart + i] = sliceOut[i];
    pos = chunkEnd;
  }
  return readings;
}

// Derive display labels and AI verification batches from contiguous passages.
// Never mutate or retokenize source tokens: vocabulary keys and timings stay tied to Hanzi.
export function prepare(tokens: Token[]) {
  const readings: Reading[] = new Array(tokens.length);
  const targetByIndex = new Map<number, PinyinTarget>();

  for (let blockStart = 0; blockStart < tokens.length;) {
    let blockEnd = Math.min(tokens.length, blockStart + BLOCK_MAX_TOKENS);
    if (blockEnd < tokens.length) {
      let split = blockEnd;
      while (split > blockStart + BLOCK_MAX_TOKENS * 0.6 && !/[。！？\n]/.test(tokens[split - 1].t)) {
        split--;
      }
      if (split > blockStart + BLOCK_MAX_TOKENS * 0.6) blockEnd = split;
    }
    const sliceOut: Reading[] = new Array(blockEnd - blockStart);
    computeBlock(tokens, blockStart, blockEnd, blockStart, blockEnd, sliceOut, targetByIndex);
    for (let i = 0; i < sliceOut.length; i++) readings[blockStart + i] = sliceOut[i];
    blockStart = blockEnd;
  }

  const batches: Batch[] = [];
  for (let start = 0; start < tokens.length;) {
    let end = start;
    let count = 0;
    while (end < tokens.length && count < BATCH_MAX_WORDS && end - start < BATCH_MAX_TOKENS) {
      const token = tokens[end++];
      if (token.w && targetByIndex.has(end - 1)) count++;
      if (count >= BATCH_MIN_WORDS && /[。！？\n]/.test(token.t)) break;
    }

    const words: PinyinTarget[] = [];
    let body = "";
    for (let i = start; i < end; i++) {
      const target = targetByIndex.get(i);
      if (target) {
        words.push(target);
        body += `[${i}]${target[1]}(${target[2]})`;
      } else {
        body += tokens[i].t;
      }
    }

    if (words.length) {
      const from = Math.max(0, start - CONTEXT_PAD_TOKENS);
      const afterEnd = Math.min(tokens.length, end + CONTEXT_PAD_TOKENS);
      let before = "";
      for (let i = from; i < start; i++) before += tokens[i].t;
      let after = "";
      for (let i = end; i < afterEnd; i++) after += tokens[i].t;
      batches.push({
        start,
        end,
        annotated: `${before.slice(-160)}⟦${body.slice(0, 14000)}⟧${after.slice(0, 160)}`,
        words,
      });
    }
    start = end;
  }

  return { readings, batches };
}
