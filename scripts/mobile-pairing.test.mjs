import assert from "node:assert/strict";
import test from "node:test";
import { buildPairingLink, normalizeSyncUrl, parsePairingHash, parsePairingInput } from "../src/lib/mobilePairing.ts";
import { encodeQr, qrSvgPath } from "../src/lib/qr.ts";

test("mobilePairing encodes and parses client-side #pair= links safely", () => {
  const url = "https://milah-mobile.example.workers.dev/";
  const token = "a1b2c3d4e5f60718293a4b5c6d7e8f90";

  const link = buildPairingLink(url, token);
  assert.ok(link, "pairing link should be built");
  assert.ok(link.startsWith("https://milah-mobile.example.workers.dev/#pair="));

  // Full URL round-trip
  const parsedFull = parsePairingInput(link);
  assert.deepEqual(parsedFull, {
    url: "https://milah-mobile.example.workers.dev",
    token,
  });

  // Hash-only round-trip (as read from window.location.hash)
  const hash = link.slice(link.indexOf("#"));
  const parsedHash = parsePairingInput(hash);
  assert.deepEqual(parsedHash, {
    url: "https://milah-mobile.example.workers.dev",
    token,
  });

  // Rejects insecure public HTTP URLs and short tokens
  assert.equal(normalizeSyncUrl("http://evil.example.com"), null);
  assert.equal(buildPairingLink("http://evil.example.com", token), null);
  assert.equal(buildPairingLink(url, "short"), null);

  // Allows local Wi-Fi testing URLs
  assert.equal(normalizeSyncUrl("http://192.168.1.42:8787/"), "http://192.168.1.42:8787");
  assert.equal(normalizeSyncUrl("http://127.0.0.1:8787"), "http://127.0.0.1:8787");
});

test("QR encoder generates valid ISO/IEC 18004 matrices with finder, timing, and SVG path", () => {
  const samples = [
    "https://milah.app",
    "https://milah-mobile.example.workers.dev/#pair=eyJ1IjoiaHR0cHM6Ly9taWxhaC1tb2JpbGUuZXhhbXBsZS53b3JrZXJzLmRldiIsInQiOiJhMWIyYzNkNGU1ZjYwNzE4MjkzYTRiNWM2ZDdlOGY5MCJ9",
  ];

  for (const payload of samples) {
    const qr = encodeQr(payload);
    assert.equal(qr.size, qr.version * 4 + 17);
    assert.equal(qr.modules.length, qr.size * qr.size);

    const at = (r, c) => qr.modules[r * qr.size + c];

    // Verify all 3 7x7 finder corners have outer dark border and 3x3 dark core
    const origins = [
      [0, 0],
      [0, qr.size - 7],
      [qr.size - 7, 0],
    ];
    for (const [or, oc] of origins) {
      for (let dr = 0; dr < 7; dr++) {
        for (let dc = 0; dc < 7; dc++) {
          const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          assert.equal(at(or + dr, oc + dc), onBorder || inCore ? 1 : 0);
        }
      }
    }

    // Verify timing patterns on row 6 and col 6
    for (let i = 8; i < qr.size - 8; i++) {
      assert.equal(at(6, i), i % 2 === 0 ? 1 : 0);
      assert.equal(at(i, 6), i % 2 === 0 ? 1 : 0);
    }

    // Format bits 8..14 run down the lower-left strip and left across the top.
    for (let i = 0; i < 7; i++) {
      assert.equal(at(qr.size - 7 + i, 8), at(8, i === 0 ? 7 : 6 - i));
    }

    // Verify fixed dark module at (size - 8, 8)
    assert.equal(at(qr.size - 8, 8), 1);

    // Verify SVG path output
    const svg = qrSvgPath(qr, 3);
    assert.equal(svg.viewBoxSize, qr.size + 6);
    assert.ok(svg.path.startsWith("M") && svg.path.includes("z"));
  }
});

test("one-scan pairing cannot redirect existing phone data to another origin", () => {
  const origin = "https://sync.example.test";
  const token = "synthetic-0123456789";
  const hash = new URL(buildPairingLink(origin, token)).hash;
  assert.deepEqual(parsePairingHash(hash, origin), { url: origin, token });
  assert.equal(parsePairingHash(hash, "https://different.example.test"), null);
  assert.equal(parsePairingHash("#pair=malformed", origin), null);
});
