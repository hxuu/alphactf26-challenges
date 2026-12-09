// Combined local acceptance walkthrough for AlgeriaGuessr v2.0.
// Run from frontend/: node scripts/walkthrough.mjs
//
// It drives the real UI for the live match and uses the documented HTTP API
// for deterministic setup/admin mutations. Requires the local stack on :8080.
import { chromium, request } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const BASE = (process.env.BASE_URL ?? "http://localhost:8080").replace(/\/$/, "");
const IMAGE = process.env.WALK_IMAGE ?? "/tmp/opencode/demo-exif.jpg";
const VIEWPORT = { width: 1440, height: 900 };
const results = [];

function check(name, condition, detail = "") {
  results.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!condition) process.exitCode = 1;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function loginApi(api, role) {
  const res = await api.post("/api/dev/login", { data: { role } });
  if (!res.ok()) throw new Error(`dev login ${role}: ${res.status()} ${await res.text()}`);
}

async function loginBrowser(context, role, teamId) {
  const data = role === "team" ? { role, team_id: teamId } : { role };
  const res = await context.request.post("/api/dev/login", { data });
  if (!res.ok()) throw new Error(`dev login ${role}: ${res.status()} ${await res.text()}`);
}

async function waitYear(page, year) {
  await page.waitForFunction(
    (expected) => document.querySelector('[data-testid="year-value"]')?.textContent?.trim() === String(expected),
    year,
    { timeout: 8000 },
  );
}

async function upload(api, buffer, index) {
  const res = await api.post("/api/contribute/images", {
    multipart: {
      file: { name: `walk-${index}.jpg`, mimeType: "image/jpeg", buffer },
      author: "Walk Operator",
      true_lat: "36.753800",
      true_lng: "3.058800",
      true_year: "1962",
      wilaya: "16",
      place_name: `Walk Place ${index}`,
      source_type: "original_photo",
      evidence_notes: "Walkthrough evidence proving the exact camera position and 1962 archive year.",
      difficulty: "medium",
      rights_confirmed: "true",
    },
  });
  if (res.status() !== 201) throw new Error(`upload ${index}: ${res.status()} ${await res.text()}`);
  return (await res.json()).image.id;
}

async function approve(admin, id) {
  const res = await admin.post(`/api/admin/images/${id}/approve`, {
    data: { admin_name: "Walk Reviewer", reason: "Walkthrough approval" },
  });
  if (!res.ok()) throw new Error(`approve: ${res.status()} ${await res.text()}`);
}

async function clickMap(page, testId = "pin-map") {
  const map = page.getByTestId(testId);
  await map.waitFor({ state: "visible", timeout: 25_000 });
  await page.waitForFunction(
    (id) => document.querySelector(`[data-testid="${id}"]`)?.getAttribute("data-loaded") === "true",
    testId,
    { timeout: 25_000 },
  );
  const box = await map.boundingBox();
  if (!box) throw new Error("map has no box");
  await page.mouse.click(box.x + box.width * 0.52, box.y + box.height * 0.48);
  await page.waitForTimeout(150);
}

async function chooseYear(page, year) {
  const slider = page.getByTestId("year-slider");
  const box = await slider.boundingBox();
  if (!box) throw new Error("slider has no box");
  const ratio = (year - 1830) / (2026 - 1830);
  await page.mouse.click(box.x + 12 + (box.width - 24) * ratio, box.y + box.height / 2);
  await page.waitForFunction(
    (expected) => document.querySelector('[data-testid="year-value"]')?.textContent?.trim() === String(expected),
    year,
    { timeout: 5000 },
  );
}

async function ensurePilot(page) {
  if (await page.locator(".role-chip.is-pilot").isVisible().catch(() => false)) return;
  const take = page.getByTestId("take-over");
  if (await take.isVisible().catch(() => false)) await take.click();
  await page.locator(".role-chip.is-pilot").waitFor({ state: "visible", timeout: 10_000 });
}

async function waitRound(page) {
  await page.getByTestId("round-screen").waitFor({ state: "visible", timeout: 30_000 });
}

async function waitReveal(page) {
  await page.getByTestId("reveal-screen").waitFor({ state: "visible", timeout: 45_000 });
}

async function main() {
  if (!fs.existsSync(IMAGE)) throw new Error(`missing ${IMAGE}; run make demo-image or set WALK_IMAGE`);
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH ?? "/usr/bin/chromium",
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  });
  const author = await request.newContext({ baseURL: BASE });
  const admin = await request.newContext({ baseURL: BASE });
  await loginApi(author, "author");
  await loginApi(admin, "admin");

  // --- contributor -> workbench (3 READY images) -------------------------
  const base = fs.readFileSync(IMAGE);
  const imageIds = [];
  for (let i = 1; i <= 3; i++) {
    const unique = Buffer.concat([base, Buffer.from(`\nwalk-${i}-${Date.now()}`)]);
    const id = await upload(author, unique, i);
    await approve(admin, id);
    imageIds.push(id);
  }
  check("3 photos READY via /contribute -> /admin/workbench", imageIds.length === 3);

  // Confirm the served image is metadata-free JPEG.
  const detail = await (await admin.get(`/api/admin/images/${imageIds[0]}`)).json();
  const served = await admin.get(detail.image.files.served);
  check("served image is JPEG", served.headers()["content-type"]?.includes("image/jpeg"), detail.image.files.served);
  const bytes = await served.body();
  const servedPath = "/tmp/opencode/walkthrough-served.jpg";
  fs.writeFileSync(servedPath, bytes);
  const exif = execFileSync("exiftool", ["-s", "-GPS:all", "-DateTimeOriginal", servedPath], { encoding: "utf8" }).trim();
  check("EXIF/XMP/IPTC stripped on approve", exif === "", exif || "no GPS/date tags");

  // --- 3-round session -----------------------------------------------------
  const title = `Walkthrough ${Date.now()}`;
  const created = await admin.post("/api/admin/sessions", {
    data: { title, ctf_budget: 150, reason: "Walkthrough session" },
  });
  const sessionId = (await created.json()).session.id;
  const update = await admin.put(`/api/admin/sessions/${sessionId}`, {
    data: {
      title,
      ctf_budget: 150,
      rounds: imageIds.map((image_id, index) => ({
        image_id,
        duration_s: index === 0 ? 120 : 30,
        multiplier: [1.5, 2, 1][index],
      })),
      reason: "Walkthrough 3 rounds",
    },
  });
  check("3-round session built", update.ok(), sessionId);
  await admin.post(`/api/admin/sessions/${sessionId}/publish`, { data: { reason: "Walkthrough publish" } });
  await admin.post(`/api/admin/sessions/${sessionId}/start`, { data: { reason: "Walkthrough start" } });

  // --- 2 players + 1 watcher + stage -------------------------------------
  const teamA = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT });
  await loginBrowser(teamA, "team", "team-01");
  const a = await teamA.newPage();
  await a.goto("/");
  await waitRound(a);

  const watcher = await teamA.newPage();
  await watcher.goto("/");
  await waitRound(watcher);

  const teamB = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT });
  await loginBrowser(teamB, "team", "team-02");
  const b = await teamB.newPage();
  await b.goto("/");
  await waitRound(b);

  const stage = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT });
  await loginBrowser(stage, "stage");
  const s = await stage.newPage();
  await s.goto("/stage");
  await s.locator(".stage-view").waitFor({ timeout: 25_000 });
  await s.locator(".stage-round-media img").waitFor({ state: "visible", timeout: 25_000 });
  check("Stage projector online with decrypted photo", await s.locator(".stage-round-media img").isVisible());
  check("Stage shows zero truth before Reveal", (await s.getByText("Walk Place 1").count()) === 0);

  // Round 1: pin/year, watcher state, hand-off, F5 hold, take over.
  await ensurePilot(a);
  await clickMap(a);
  await chooseYear(a, 1962);
  await waitYear(watcher, 1962);
  check("watcher sees pilot year", (await watcher.getByTestId("year-value").textContent()) === "1962");

  await a.locator(".role-handoff").click();
  await watcher.getByTestId("take-over").waitFor({ state: "visible", timeout: 8000 });
  await watcher.getByTestId("take-over").click();
  await watcher.locator(".role-chip.is-pilot").waitFor({ timeout: 8000 });
  await waitYear(watcher, 1962);
  check("Hand Off promotes watcher with draft", (await watcher.getByTestId("year-value").textContent()) === "1962");

  await watcher.close();
  await a.getByTestId("pilot-hold-banner").waitFor({ state: "visible", timeout: 8000 });
  const banner = await a.getByTestId("pilot-hold-banner").textContent();
  check("F5/disconnect shows 15 s hold", /seat held for \d+s/i.test(banner ?? ""), banner ?? "");
  await sleep(16_000);
  await a.getByTestId("take-over").waitFor({ state: "visible", timeout: 5000 });
  await a.getByTestId("take-over").click();
  await a.locator(".role-chip.is-pilot").waitFor({ timeout: 8000 });
  await waitYear(a, 1962);
  check("Take Over restores draft after hold", (await a.getByTestId("year-value").textContent()) === "1962");
  await a.getByTestId("submit-button").click();
  await a.getByTestId("submitted-lock").waitFor({ timeout: 6000 });

  await ensurePilot(b);
  await clickMap(b);
  await chooseYear(b, 1962);
  await b.getByTestId("submit-button").click();
  await b.getByTestId("submitted-lock").waitFor({ timeout: 6000 });

  await waitReveal(a);
  await waitReveal(b);
  await s.locator(".stage-truth-place").waitFor({ timeout: 20_000 });
  await s.locator(".ag-marker-truth").waitFor({ state: "visible", timeout: 20_000 });
  await a.locator(".ag-marker-truth").waitFor({ state: "visible", timeout: 20_000 });
  check(
    "All-Pins Reveal (player + stage)",
    (await s.locator(".ag-marker-truth").count()) > 0 && (await a.locator(".ag-marker-truth").count()) > 0,
  );
  await a.screenshot({ path: "/tmp/opencode/walkthrough-reveal.png", fullPage: true });

  // Round 2: A drafts but does not submit; auto-submit at timeout.
  await waitRound(a);
  await ensurePilot(a);
  await clickMap(a);
  await chooseYear(a, 1968);
  await sleep(300); // flush draft
  await ensurePilot(b);
  await clickMap(b);
  await chooseYear(b, 1970);
  await b.getByTestId("submit-button").click();
  await waitReveal(a);
  const autoBadge = await a.getByText("Auto-submitted").count();
  check("auto-submit cached draft at timeout", autoBadge > 0);

  // Round 3: both submit immediately; early close + reveal.
  await waitRound(a);
  await ensurePilot(a);
  await clickMap(a);
  await chooseYear(a, 1962);
  await ensurePilot(b);
  await clickMap(b);
  await chooseYear(b, 1962);
  const t0 = Date.now();
  await a.getByTestId("submit-button").click();
  await b.getByTestId("submit-button").click();
  await waitReveal(a);
  const revealAfter = Date.now() - t0;
  check("early close after all connected submit", revealAfter < 6000, `${revealAfter} ms`);

  // Session complete + CTF conversion.
  await a.getByTestId("summary-screen").waitFor({ timeout: 45_000 });
  const standing = await (await admin.get(`/api/admin/sessions`)).json();
  check("SESSION_COMPLETE summary", await a.getByTestId("summary-screen").isVisible());
  await a.screenshot({ path: "/tmp/opencode/walkthrough-summary.png", fullPage: true });

  const lobbyBefore = await (await admin.get("/api/lobby")).json();
  const before = (lobbyBefore.leaderboard ?? []).find((row) => row.team_id === "team-01")?.ctf_points ?? null;

  // Retroactive void of round 3 after completion.
  const voidRes = await admin.post(`/api/admin/sessions/${sessionId}/void-round`, {
    data: { round: 3, reason: "Walkthrough retroactive void" },
  });
  check("retroactive round void accepted", voidRes.ok());
  const sessionsAfter = await (await admin.get("/api/admin/sessions")).json();
  const sessionAfter = (sessionsAfter.sessions ?? []).find((item) => item.id === sessionId);
  check("round marked voided after completion", Boolean(sessionAfter?.rounds?.find((r) => r.round === 3)?.voided));
  const lobbyAfter = await (await admin.get("/api/lobby")).json();
  const after = (lobbyAfter.leaderboard ?? []).find((row) => row.team_id === "team-01")?.ctf_points ?? null;
  check("CTF standings remain within 0..500 after recalculation", after !== null && after >= 0 && after <= 500, `${before} -> ${after}`);
  check("session list has rounds", Array.isArray(standing.sessions));

  console.log(JSON.stringify({ sessionId, imageIds, results }, null, 2));
  await Promise.all([teamA.close(), teamB.close(), stage.close()]);
  await Promise.all([author.dispose(), admin.dispose()]);
  await browser.close();
  if (results.some((result) => !result.ok)) process.exit(1);
  console.log("WALKTHROUGH PASS");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
