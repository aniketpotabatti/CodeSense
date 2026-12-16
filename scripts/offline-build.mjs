import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const root = ".vercel/output/static";
const assets = readdirSync(join(root, "assets"), { recursive: true })
  .filter(name => /\.(js|css|woff2?|ttf|svg|png)$/.test(name))
  .map(name => "/assets/" + name.replaceAll("\\", "/")).sort();
if (!assets.some(path => path.includes("monaco-pane")) || !assets.some(path => path.includes("ts.worker"))) {
  throw Error("Editor or language workers missing from production assets");
}
let total = 0;
for (const path of assets) {
  const size = gzipSync(readFileSync(join(root, path))).length;
  total += size;
  const limit = path.includes("ts.worker") ? 1550 : path.includes("editor.api") ? 760 : 350;
  if (size > limit * 1024) throw Error(path + " exceeds " + limit + " KiB gzip (" + size + " bytes)");
}
console.log("Offline assets:", assets.length, Math.ceil(total / 1024), "KiB gzip");
if (total > 4 * 1024 * 1024) throw Error("Offline assets exceed 4 MiB gzip");

const template = readFileSync("scripts/offline-worker.js", "utf8");
const files = ["/", "/favicon.svg", "/apple-touch-icon.png", "/manifest.webmanifest", ...assets];
const hash = createHash("sha256").update(template).update(JSON.stringify(files));
for (const file of files.slice(1, 3)) hash.update(readFileSync(join(root, file)));
const version = hash.digest("hex").slice(0, 16);
writeFileSync(join(root, "offline.js"), template
  .replace('"CACHE_VERSION"', JSON.stringify(version))
  .replace('["ASSET_LIST"]', JSON.stringify(files)));
