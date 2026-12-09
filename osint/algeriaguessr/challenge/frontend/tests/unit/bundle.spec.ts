import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const dist = path.resolve(process.cwd(), "dist");
const indexHtml = path.join(dist, "index.html");

test.describe("U17 · initial Lobby JS budget", () => {
  test("initial JS (script + modulepreload) stays <= 350 kB gzip and excludes MapLibre", () => {
    expect(
      fs.existsSync(indexHtml),
      `Missing ${indexHtml}. Run "npm run build" in frontend/ before the bundle test.`,
    ).toBe(true);

    const html = fs.readFileSync(indexHtml, "utf8");
    const refs = new Set<string>();
    for (const match of html.matchAll(/<script[^>]*\bsrc="([^"]+\.js)"/g)) refs.add(match[1]);
    for (const match of html.matchAll(/<link[^>]*\bmodulepreload[^>]*\bhref="([^"]+\.js)"/g)) refs.add(match[1]);
    for (const match of html.matchAll(/<link[^>]*\bhref="([^"]+\.js)"[^>]*\bmodulepreload/g)) refs.add(match[1]);

    expect(refs.size).toBeGreaterThan(0);
    let gzipTotal = 0;
    for (const ref of refs) {
      const file = path.join(dist, ref.replace(/^\//, ""));
      const raw = fs.readFileSync(file);
      gzipTotal += zlib.gzipSync(raw, { level: 9 }).length;
      expect(ref, "MapLibre must not be part of the initial Lobby bundle").not.toMatch(/maplibre|pmtiles/i);
    }

    expect(gzipTotal).toBeLessThanOrEqual(350 * 1024);
    const assets = fs.readdirSync(path.join(dist, "assets"));
    expect(assets.some((name) => /maplibre/i.test(name) && name.endsWith(".js"))).toBe(true);
  });
});
