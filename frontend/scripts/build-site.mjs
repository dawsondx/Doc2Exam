import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const siteDist = path.resolve(frontendDir, "../site-dist");
const demoDist = path.join(siteDist, "demo");
const tscBin = path.join(frontendDir, "node_modules/typescript/bin/tsc");
const viteBin = path.join(frontendDir, "node_modules/vite/bin/vite.js");

function runNode(bin, args, label) {
  const result = spawnSync(process.execPath, [bin, ...args], {
    cwd: frontendDir,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    console.error(`[build-site] ${label} failed with exit code ${result.status ?? "unknown"}`);
    process.exit(result.status ?? 1);
  }
}

runNode(tscBin, ["-b"], "tsc -b");
runNode(viteBin, ["build", "--mode", "public", "--outDir", "../site-dist", "--emptyOutDir"], "public (BYOK) build");
runNode(viteBin, ["build", "--mode", "publicmock", "--outDir", "../site-dist/demo", "--emptyOutDir"], "publicmock (demo) build");

// Remove root-only Pages metadata and legacy 8-step demo docs copied from frontend/public into /demo/.
fs.rmSync(path.join(demoDist, "CNAME"), { force: true });
fs.rmSync(path.join(demoDist, "demo"), { recursive: true, force: true });

const requiredFiles = [
  path.join(siteDist, "index.html"),
  path.join(siteDist, "CNAME"),
  path.join(demoDist, "index.html"),
];
for (const file of requiredFiles) {
  if (!fs.existsSync(file)) {
    console.error(`[build-site] Missing expected artifact: ${file}`);
    process.exit(1);
  }
}
if (fs.existsSync(path.join(demoDist, "CNAME"))) {
  console.error("[build-site] Unexpected CNAME found in site-dist/demo/");
  process.exit(1);
}

console.log("[build-site] Built dual-entry site-dist/ (/ BYOK + /demo/ mock demo).");
