import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trimEnd();
const root = git("rev-parse", "--show-toplevel");
const canonical = path.resolve(git("rev-parse", "--path-format=absolute", "--git-common-dir"), "..");
const executable = path.join(canonical, "src-tauri/target/release/bundle/macos/Milah.app/Contents/MacOS/milah");
console.log("Checkout", root, root === canonical ? "(authoritative)" : "(alternate; reconcile against authoritative checkout)");
console.log("Branch", git("branch", "--show-current") || "(detached)", "\nHEAD", git("rev-parse", "HEAD"));
console.log(git("worktree", "list"));
console.log(git("log", "-5", "--oneline"));
console.log(git("status", "--short"));
if (existsSync(executable)) {
  const digest = createHash("sha256").update(readFileSync(executable)).digest("hex");
  console.log("Canonical executable", executable, statSync(executable).mtime.toISOString(), digest);
  const receipts = JSON.parse(readFileSync(new URL("../docs/milah/verified-builds.json", import.meta.url)));
  const record = receipts.find(r => r.sha256 === digest);
  console.log("Verified production source baseline", record?.revision ?? "unverified; compare production build assets and capture the native window");
  if (record) {
    const baseRev = record.revision.split("+")[0];
    const note = baseRev === record.revision ? "" : ` (base commit ${baseRev}; receipt recorded uncommitted working-tree build)`;
    console.log(`Tracked differences from baseline${note} (including working copy):\n` + git("diff", "--name-status", baseRev, "--", "src", "src-tauri", "index.html", "package*.json", "vite.config.ts", "scripts"));
  }
} else console.log("Canonical executable missing");
console.log("Read AGENTS.md, HANDOFF.md and the current design register in DESIGN.md before editing.");
