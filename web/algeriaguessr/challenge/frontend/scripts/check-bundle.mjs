// Enforces the initial Lobby JS budget: <= 350 kB gzip.
// Counts every module the browser must load before the Lobby route paints.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const root = path.resolve(process.cwd());
const dist = path.join(root, "dist");
const html = fs.readFileSync(path.join(dist, "index.html"), "utf8");

const jsRefs = new Set();
for (const m of html.matchAll(/<script[^>]*\bsrc="([^"]+\.js)"/g)) jsRefs.add(m[1]);
for (const m of html.matchAll(/<link[^>]*\bmodulepreload[^>]*\bhref="([^"]+\.js)"/g)) jsRefs.add(m[1]);
for (const m of html.matchAll(/<link[^>]*\bhref="([^"]+\.js)"[^>]*\bmodulepreload/g)) jsRefs.add(m[1]);

let total = 0;
const rows = [];
for (const ref of jsRefs) {
  const file = path.join(dist, ref.replace(/^\//, ""));
  const buf = fs.readFileSync(file);
  const gz = zlib.gzipSync(buf, { level: 9 }).length;
  total += gz;
  rows.push({ file: ref, raw: buf.length, gzip: gz });
}
rows.sort((a, b) => b.gzip - a.gzip);

const limit = 350 * 1024;
const fmt = (n) => `${(n / 1024).toFixed(1)} kB`;
console.log("Initial Lobby JS (gzip):");
for (const r of rows) console.log(`  ${r.file}  raw ${fmt(r.raw)}  gzip ${fmt(r.gzip)}`);
console.log(`TOTAL gzip: ${fmt(total)} (budget ${fmt(limit)})`);

const lazyLoaded = [...fs.readdirSync(path.join(dist, "assets"))]
  .filter((f) => f.endsWith(".js"))
  .filter((f) => !rows.some((r) => r.file.endsWith(f)));
if (lazyLoaded.some((f) => /maplibre|pmtiles/i.test(f))) {
  console.log("Lazy map chunks present (good):", lazyLoaded.filter((f) => /maplibre|pmtiles/i.test(f)).join(", "));
}

if (total > limit) {
  console.error(`FAIL: initial Lobby JS is ${fmt(total)} gzip, over the ${fmt(limit)} budget.`);
  process.exit(1);
}
console.log("PASS: initial Lobby JS within budget.");
