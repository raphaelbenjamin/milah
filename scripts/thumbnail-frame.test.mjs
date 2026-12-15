import test from "node:test";
import assert from "node:assert/strict";
import { thumbnailFrame } from "../src/lib/thumbnailFrame.ts";

function sample(left, right, top = 0, tone = 180) {
  const pixels = new Uint8ClampedArray(64 * 36 * 4);
  for (let y = 0; y < 36; y++) {
    for (let x = 0; x < 64; x++) {
      const i = (64 * y + x) * 4;
      if (x >= left && x < 64 - right && y >= top && y < 36 - top) pixels[i] = tone;
      pixels[i + 3] = 255;
    }
  }
  return pixels;
}

test("square artwork fills the width without losing its edges", () => {
  assert.equal(thumbnailFrame(sample(14, 14), 16 / 9).scale, 64 / 36);
});
test("wide titles, asymmetric shadows and dark frames stay intact", () => {
  for (const pixels of [sample(0, 0), sample(14, 0), sample(0, 0, 0, 8)]) {
    assert.deepEqual(thumbnailFrame(pixels, 16 / 9), { scale: 1, clipPath: undefined });
  }
});
test("letterboxed fallback retains its full width", () => {
  const frame = thumbnailFrame(sample(0, 0, 4), 4 / 3);
  assert.equal(frame.scale, 1);
  assert.ok(frame.clipPath);
});
