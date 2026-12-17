import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { NativeReaderAudio } from "../src/views/reader/NativeReaderAudio.ts";

async function withVite(fn) {
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    esbuild: { jsx: "automatic" },
  });
  try {
    return await fn((path) => vite.ssrLoadModule(path));
  } finally {
    await vite.close();
  }
}

test("Chinese study modes never leak into Italian, Spanish, French, or Hebrew", async () => {
  await withVite(async (load) => {
    const { langStudyFlag, langStudyKey, readerAnnotationSpacing, readerLook, ANNOTATION_LINE_HEIGHT, PAPERS, paper } = await load("/src/lib/reading.ts");
    // Simulate a learner who enabled Translate-with-lantern & Pinyin while studying Chinese.
    const settings = {
      lang: "it",
      line_height: "1.85",
      font_size_it: "17",
      font_size_es: "17",
      font_size_fr: "17",
      font_size_he: "17",
      chinese_pinyin_only: "1",
      reader_lantern_translate: "1",
      reader_hover_translation: "1",
      reader_inline_translations: "1",
    };

    // Legacy global flags migrate cleanly to Mandarin only.
    assert.equal(langStudyFlag(settings, "reader_lantern_translate", "zh"), true);
    assert.equal(readerAnnotationSpacing(settings, "zh"), true);

    // Italian, Spanish, French, and Hebrew remain clean OFF with normal line spacing.
    for (const other of ["it", "es", "fr", "he"]) {
      assert.equal(langStudyFlag(settings, "reader_lantern_translate", other), false, `${other} lantern translate leaked`);
      assert.equal(langStudyFlag(settings, "reader_hover_translation", other), false, `${other} hover leaked`);
      assert.equal(langStudyFlag(settings, "reader_inline_translations", other), false, `${other} inline leaked`);
      assert.equal(readerAnnotationSpacing(settings, other), false, `${other} annotation spacing leaked`);
      assert.equal(readerLook(settings, other).lineHeight, 1.85, `${other} lineHeight was bloated`);
    }

    // Explicitly enabling for Italian affects ONLY Italian and keeps Compact < Comfortable < Airy on the exact pixel grid.
    const itEnabled = { ...settings, [langStudyKey("reader_lantern_translate", "it")]: "1" };
    assert.equal(langStudyFlag(itEnabled, "reader_lantern_translate", "it"), true);
    assert.equal(readerLook(itEnabled, "it").lineHeightPx, 48);
    assert.equal(langStudyFlag(itEnabled, "reader_lantern_translate", "es"), false);

    const compactOff = readerLook({ line_height: "1.52", font_size_it: "17" }, "it").lineHeight;
    const comfortOff = readerLook({ line_height: "1.85", font_size_it: "17" }, "it").lineHeight;
    const airyOff = readerLook({ line_height: "2.2", font_size_it: "17" }, "it").lineHeight;
    assert.equal(compactOff, 1.52);
    assert.equal(comfortOff, 1.85);
    assert.equal(airyOff, 2.2);

    const pinBase = { [langStudyKey("reader_inline_translations", "it")]: "1", font_size_it: "17" };
    const compactPin = readerLook({ ...pinBase, line_height: "1.52" }, "it");
    const comfortPin = readerLook({ ...pinBase, line_height: "1.85" }, "it");
    const airyPin = readerLook({ ...pinBase, line_height: "2.2" }, "it");
    assert.ok(compactPin.lineHeightPx < comfortPin.lineHeightPx && comfortPin.lineHeightPx < airyPin.lineHeightPx,
      `Expected distinct spacing tiers with pins: ${compactPin.lineHeightPx}, ${comfortPin.lineHeightPx}, ${airyPin.lineHeightPx}`);
    // Verify exact Small (14/11/12), Medium (17/13/14), Large (20/15/17) presets and Compact annotated rhythm bands.
    for (const [size, gloss, sentence, minPx, maxPx] of [[14, 11, 12, 34, 37], [17, 13, 14, 40, 44], [20, 15, 17, 46, 50]]) {
      const look = readerLook({ [langStudyKey("reader_inline_translations", "it")]: "1", line_height: "1.52", font_size_it: String(size) }, "it");
      assert.equal(look.size, size);
      assert.equal(look.glossSize, gloss);
      assert.equal(look.sentenceSize, sentence);
      assert.ok(look.lineHeightPx >= minPx && look.lineHeightPx <= maxPx,
        `Compact ${size}px lineHeightPx=${look.lineHeightPx} outside [${minPx}, ${maxPx}]`);
    }

    // Hebrew preserves niqqud clearance even on Compact.
    assert.ok(readerLook({ line_height: "1.52", font_size_he: "17" }, "he").lineHeight >= 1.8);

    // Essential 4 themes only (Auto, Light, Dark, Paper) with clean legacy migration.
    assert.deepEqual(PAPERS.map((p) => p.id), ["auto", "light", "dark", "paper"]);
    assert.equal(paper("sepia").id, "paper");
    assert.equal(paper("ink").id, "dark");
    assert.equal(paper("night").id, "dark");
    assert.equal(paper("dusk").id, "dark");
  });
});

test("Read-along semantic palettes meet >= 4.5:1 WCAG contrast for Normal and Dimmed states across Dark, Light, and Paper", async () => {
  const fs = await import("node:fs");
  const css = fs.readFileSync(new URL("../src/styles/reader-eleven.css", import.meta.url), "utf8");
  const hexLum = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  const contrast = (a, b) => {
    const l1 = hexLum(a), l2 = hexLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const blocks = [
    { name: "light", bg: "#ffffff", re: /\.paper-light\s*\{([\s\S]*?)\}/ },
    { name: "dark", bg: "#000000", re: /\.paper-dark\s*\{([\s\S]*?)\}/ },
    { name: "paper", bg: "#f6f1e6", re: /\.paper-paper\s*\{([\s\S]*?)\}/ },
  ];
  const tokens = ["--read-along-bright", "--read-along-dim", "--milah-word-new", "--milah-word-learning",
    "--read-along-new-dim", "--read-along-learn-dim", "--read-gloss-color", "--read-gloss-dim"];
  for (const { name, bg, re } of blocks) {
    const match = css.match(re);
    assert.ok(match, `Missing ${name} palette block`);
    for (const token of tokens) {
      const m = match[1].match(new RegExp(`${token}:\\s*(#[0-9a-fA-F]{6})`));
      assert.ok(m, `Missing hex token ${token} in ${name}`);
      const ratio = contrast(m[1], bg);
      assert.ok(ratio >= 4.5, `${name} ${token} (${m[1]} on ${bg}) contrast ${ratio.toFixed(2)}:1 < 4.5:1`);
    }
  }
});

test("LanternSpring glides smoothly with 1.6 velocity carry-over and converges cleanly", async () => {
  await withVite(async (load) => {
    const { LanternSpring } = await load("/src/views/reader/lanternSpring.ts");
    const spring = new LanternSpring();
    spring.snap({ x: 0, y: 100, width: 40, height: 24 });

    // Start gliding to word 2.
    assert.equal(spring.moveTo({ x: 60, y: 100, width: 55, height: 24 }), true);
    for (let i = 0; i < 4; i++) spring.step(1 / 60);
    const midX = spring.current.x;
    assert.ok(midX > 10 && midX < 55, `Expected smooth mid-flight position, got ${midX}`);

    // Word 3 arrives mid-flight: spring continues smoothly without teleporting or overshooting.
    spring.moveTo({ x: 130, y: 100, width: 70, height: 24 });
    let prevX = midX;
    let steps = 0;
    while (spring.step(1 / 60) && steps < 60) {
      assert.ok(spring.current.x >= prevX - 0.01, "Spring must not snap backward");
      assert.ok(spring.current.x <= 130.5, `Spring overshot target: ${spring.current.x}`);
      prevX = spring.current.x;
      steps++;
    }
    assert.equal(spring.active, false);
    assert.equal(spring.current.x, 130);
    assert.equal(spring.current.width, 70);
  });
});

test("NativeReaderAudio interpolates smoothly between advancing render polls and locks on pause", async () => {
  let nativePos = 10.0;
  globalThis.window = {
    __TAURI_INTERNALS__: {
      invoke: async (_, { action, value }) => {
        if (action === 0) return 600;
        if (action === 3) nativePos = value;
        return nativePos;
      },
    },
  };
  const audio = new NativeReaderAudio(7, () => {}, () => {}, assert.fail);
  await audio.open();
  audio.currentTime = 10.0;
  await audio.play();

  // First advancing poll anchors the monotonic render clock.
  nativePos = 10.05;
  audio.poll();
  await new Promise((r) => setTimeout(r, 45));
  const interpolated = audio.currentTime;
  assert.ok(interpolated > 10.05 && interpolated <= 10.30, `Expected smooth interpolation, got ${interpolated}`);

  // Pausing immediately preserves the rendered word position without jumping backward.
  audio.pause();
  const pausedAt = audio.currentTime;
  assert.ok(pausedAt >= interpolated - 1e-6);
  audio.close();
});

test("a suspended animation snaps to the latest RTL word on wake", async () => {
  const { LanternSpring } = await import("../src/views/reader/lanternSpring.ts");
  const spring = new LanternSpring();
  spring.snap({ x: 200, y: 80, width: 52, height: 24 });
  const word = { x: 100, y: 80, width: 80, height: 24 };
  spring.moveTo(word);
  assert.ok(spring.step(1/120));
  assert.equal(spring.step(2), false);
  assert.deepEqual(spring.current, word);
});

test("speech errors, cancellation and late boundaries cannot finish a lesson or move the lantern", async () => {
  await withVite(async load => {
    const { speak } = await load("/src/lib/tts.ts");
    const utterances = [], events = [];
    globalThis.SpeechSynthesisUtterance = class {};
    globalThis.speechSynthesis = {
      cancel() {}, speak(u) { utterances.push(u); },
    };
    globalThis.window = { setTimeout, clearTimeout };
    const opts = { lang: "it", rate: 1, onWord: i => events.push(i), onEnd: ok => events.push(ok) };
    speak("uno due", opts);
    utterances[0].onerror();
    utterances[0].onend();
    utterances[0].onboundary({charIndex: 4});
    const second = speak("uno due", opts);
    utterances[1].onstart();
    second.stop();
    utterances[1].onboundary({charIndex: 4});
    speak("uno due", opts);
    utterances[2].onboundary({charIndex: 0});
    utterances[2].onend();
    assert.deepEqual(events, [false, false, 0, true]);
  });
});

test("preload survives moving the cursor and expires when the lesson changes", async () => {
  const { LanternAhead } = await import("../src/views/reader/lanternAhead.ts");
  const ahead = new LanternAhead();
  let finish;
  const start = () => ahead.load(0, 120, ["a"], () => new Promise(resolve => {finish = resolve;}));
  const pending = start();
  assert.equal(ahead.needs(45, 600), false);
  finish([{translation:"uno"}]);
  assert.ok(await pending);
  assert.equal(ahead.cache.get("a"), "uno");
  assert.equal(ahead.needs(105, 600), true);
  const old = start();
  const late = finish;
  ahead.reset();
  const current = start();
  late([{translation:"stale"}]);
  assert.equal(await old, false);
  assert.equal(ahead.needs(420, 600), false);
  finish([{translation:"new"}]);
  await current;
  assert.equal(ahead.cache.get("a"), "new");
  assert.equal(ahead.needs(119, 120), false);
});
