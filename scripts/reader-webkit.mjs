// Run on macOS with node scripts/reader-webkit.mjs. Only synthetic lesson data.
import { build } from "vite";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";

const temp = mkdtempSync(join(tmpdir(), "milah-reader-layout-"));
const outDir = join(temp, "dist");
const fixture = "scripts/reader-webkit-fixture.js";
const styles = readFileSync("src/main.tsx", "utf8").split("import React from")[0].replaceAll('"./', '"/src/');
const report = 'window.webkit.messageHandlers.result.postMessage';
const server = createServer((req, res) => {
  if (req.url === "/") {
    res.setHeader("Content-Type","text/html");
    res.end(`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css">
      <script>
      const mediaQuery = window.matchMedia.bind(window);
      ${report}("sample WebKit reduced motion: "+mediaQuery("(prefers-reduced-motion)").matches);
      window.onerror=(msg,url,line)=>${report}(msg+" "+line);
      window.onunhandledrejection=e=>${report}(String(e.reason));</script>
      <div id="root" class="app immersive" style="display:flex;height:900px;width:1440px"></div>
      <script type="module" src="/fixture.js"></script>`);
    return;
  }
  const path = join(outDir, req.url);
  if (!/^\/[\w./-]+$/.test(req.url) || req.url.includes("..") || !existsSync(path)) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader("Content-Type", path.endsWith(".css") ? "text/css" : "text/javascript");
  res.end(readFileSync(path));
});
try {
  execFileSync("xcrun", ["clang", "-fobjc-arc", "-framework", "WebKit", "-framework", "AppKit",
    "scripts/reader-webkit.m", "-o", join(temp, "probe")]);
  await build({
    configFile: false, define: { "process.env.NODE_ENV": JSON.stringify("production") }, logLevel: "error",
    plugins: [{
      name: "reader-test",
      transform: (code, id) => id.endsWith(fixture) ? styles + code : null,
    }],
    build: { target: "safari16", outDir, lib: {entry: fixture, formats:["es"], fileName: () => "fixture.js", cssFileName:"fixture"} },
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const probe = spawn(join(temp, "probe"), ["http://127.0.0.1:"+server.address().port+"/"],
    {stdio:"inherit", env: {...process.env, MILAH_DATA_DIR:temp}});
  const [code] = await once(probe, "exit");
  process.exitCode = code ?? 1;
} finally {
  server.close();
  rmSync(temp, {recursive:true, force:true});
}
