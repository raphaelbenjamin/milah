/**
 * One-tap iPhone pairing link codec.
 *
 * Uses the URL hash fragment (`#pair=<base64url>`) so the private sync token
 * is NEVER sent to any server in HTTP logs or Referer headers.
 */

export interface MobilePairPayload {
  url: string;
  token: string;
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(encoded: string): string {
  const padded = encoded.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (encoded.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function normalizeSyncUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === "https:";
    const isLocalHttp =
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname.endsWith(".local") ||
        /^10\.\d+\.\d+\.\d+$/.test(parsed.hostname) ||
        /^192\.168\.\d+\.\d+$/.test(parsed.hostname) ||
        /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(parsed.hostname));
    if (!isHttps && !isLocalHttp) return null;
    return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

export function buildPairingLink(url: string, token: string): string | null {
  const cleanUrl = normalizeSyncUrl(url);
  const cleanToken = token.trim();
  if (!cleanUrl || cleanToken.length < 16) return null;
  const payload = JSON.stringify({ u: cleanUrl, t: cleanToken });
  return `${cleanUrl}/#pair=${toBase64Url(payload)}`;
}

/**
 * Parse a pairing URL (`https://.../#pair=...`), hash fragment (`#pair=...`),
 * or raw JSON string into validated `{ url, token }`.
 */
export function parsePairingInput(raw: string, fallbackOrigin?: string): MobilePairPayload | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let encoded = "";
  const hashIdx = trimmed.indexOf("#pair=");
  if (hashIdx >= 0) {
    encoded = trimmed.slice(hashIdx + 6).split(/[&#\s]/)[0] || "";
  } else if (trimmed.startsWith("pair=")) {
    encoded = trimmed.slice(5).split(/[&#\s]/)[0] || "";
  }

  let parsedObj: Record<string, unknown> | null = null;
  if (encoded) {
    try {
      parsedObj = JSON.parse(fromBase64Url(encoded)) as Record<string, unknown>;
    } catch {
      return null;
    }
  } else if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      parsedObj = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return null;
    }
  } else {
    return null;
  }

  if (!parsedObj || typeof parsedObj !== "object") return null;
  const rawUrl = String(parsedObj.u ?? parsedObj.url ?? fallbackOrigin ?? "");
  const rawToken = String(parsedObj.t ?? parsedObj.token ?? "").trim();
  const cleanUrl = normalizeSyncUrl(rawUrl);
  if (!cleanUrl || rawToken.length < 16) return null;
  return { url: cleanUrl, token: rawToken };
}

// A fragment can come from any sender. Only auto-connect to the hosting Worker.
export function parsePairingHash(hash: string, origin: string): MobilePairPayload | null {
  if (!hash.startsWith("#pair=")) return null;
  const pair = parsePairingInput(hash, origin);
  return pair && new URL(pair.url).origin === origin ? pair : null;
}
