#!/usr/bin/env node
/**
 * Local Node server that runs the exact same Cloudflare Worker sync engine (syncCore.mjs)
 * over Node's built-in node:sqlite and serves dist-mobile/ on the same origin.
 * Useful for automated tests and local LAN preview before deploying to Cloudflare Workers.
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { handleApiRequest } from "./src/syncCore.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

export function createNodeSqliteAdapter(sqlite) {
  return {
    async first(sql, params = []) {
      const stmt = sqlite.prepare(sql);
      return stmt.get(...params) ?? null;
    },
    async all(sql, params = []) {
      const stmt = sqlite.prepare(sql);
      return stmt.all(...params);
    },
    async run(sql, params = []) {
      const stmt = sqlite.prepare(sql);
      return stmt.run(...params);
    },
    async batch(statements) {
      const out = [];
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        for (const { sql, params = [] } of statements) {
          const stmt = sqlite.prepare(sql);
          out.push(stmt.run(...params));
        }
        sqlite.exec("COMMIT");
      } catch (err) {
        sqlite.exec("ROLLBACK");
        throw err;
      }
      return out;
    },
  };
}

export function openLocalSyncDb(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const sqlite = new DatabaseSync(dbPath);
  const schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  sqlite.exec(schema);
  return sqlite;
}

export function createLocalSyncServer({
  dbPath = "/tmp/milah-mobile-sync/local.db",
  staticDir = path.resolve(__dirname, "../dist-mobile"),
  token = process.env.MILAH_SYNC_TOKEN || "",
} = {}) {
  const sqlite = openLocalSyncDb(dbPath);
  const db = createNodeSqliteAdapter(sqlite);

  const server = http.createServer(async (req, res) => {
    try {
      const origin = `http://${req.headers.host || "127.0.0.1"}`;
      const url = new URL(req.url || "/", origin);

      if (url.pathname.startsWith("/api/")) {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = chunks.length && !["GET", "HEAD"].includes(req.method || "GET")
          ? Buffer.concat(chunks)
          : undefined;
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
          if (typeof v === "string") headers.set(k, v);
          else if (Array.isArray(v)) headers.set(k, v.join(", "));
        }
        const webReq = new Request(url.toString(), {
          method: req.method || "GET",
          headers,
          body,
        });
        const webRes = await handleApiRequest(webReq, db, token);
        res.statusCode = webRes.status;
        webRes.headers.forEach((v, k) => res.setHeader(k, v));
        const buf = Buffer.from(await webRes.arrayBuffer());
        res.end(buf);
        return;
      }

      // Serve static PWA files from dist-mobile/
      const cleanPath = url.pathname === "/" ? "/index.html" : url.pathname;
      const target = path.resolve(staticDir, `.${cleanPath}`);
      let filePath = target.startsWith(staticDir) && fs.existsSync(target) && fs.statSync(target).isFile()
        ? target
        : path.join(staticDir, "index.html");
      if (!fs.existsSync(filePath)) {
        res.statusCode = 404;
        res.end("dist-mobile not built yet. Run npm run mobile:build first.");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.statusCode = 200;
      res.setHeader("content-type", MIME[ext] || "application/octet-stream");
      if (ext === ".html" || filePath.endsWith("sw.js")) {
        res.setHeader("cache-control", "no-cache");
      }
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      res.statusCode = 500;
      res.setHeader("content-type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    }
  });

  return {
    server,
    sqlite,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          sqlite.close();
          resolve();
        });
      }),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8787);
  const host = process.env.HOST || "0.0.0.0";
  const token = process.env.MILAH_SYNC_TOKEN || "";
  if (token.length < 16) {
    console.error("Set MILAH_SYNC_TOKEN (at least 16 characters) before starting local-server.mjs");
    process.exit(1);
  }
  const dbPath = process.env.MILAH_SYNC_DB || "/tmp/milah-mobile-sync/local.db";
  const { server } = createLocalSyncServer({ dbPath, token });
  server.listen(port, host, () => {
    console.log(`Milah Mobile local sync server listening on http://${host}:${port} (DB: ${dbPath})`);
  });
}
