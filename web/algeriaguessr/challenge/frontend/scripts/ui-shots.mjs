// Orchestrator visual audit screenshots. Run from frontend/.
//   BASE_URL=http://localhost:8080 node scripts/ui-shots.mjs
// It only reads/sets up disposable local data; no test-results directory is used.
import { chromium, request } from "@playwright/test";
import fs from "node:fs";

const BASE = (process.env.BASE_URL ?? "http://localhost:8080").replace(/\/$/, "");
const OUT = process.env.SHOT_DIR ?? "/tmp/opencode/ui-shots";
const IMAGE = process.env.SHOT_IMAGE ?? "/tmp/opencode/demo-algeria.jpg";
const VIEWPORT = { width: 1440, height: 900 };
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loginBrowser(ctx, role, teamId) {
  const data = role === "team" ? { role, team_id: teamId } : { role };
  const res = await ctx.request.post("/api/dev/login", { data });
  if (!res.ok()) throw new Error(`login ${role}: ${res.status()} ${await res.text()}`);
}

async function loginApi(api, role) {
  const res = await api.post("/api/dev/login", { data: { role } });
  if (!res.ok()) throw new Error(`login ${role}: ${res.status()} ${await res.text()}`);
}

async function shot(page, name) {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  console.log(`shot ${OUT}/${name}.png`);
}

async function uploadReady(admin, author) {
  const buf = Buffer.concat([fs.readFileSync(IMAGE), Buffer.from(`\nui-shot-${Date.now()}`)]);
  const upload = await author.post("/api/contribute/images", {
    multipart: {
      file: { name: "ui-shot.jpg", mimeType: "image/jpeg", buffer: buf },
      author: "UI Audit",
      true_lat: "36.753800",
      true_lng: "3.058800",
      true_year: "1962",
      wilaya: "16",
      place_name: "Algiers, Rue Didouche Mourad",
      source_type: "original_photo",
      evidence_notes: "Archival caption and the street geometry prove the exact camera position and year.",
      difficulty: "medium",
      rights_confirmed: "true",
    },
  });
  if (upload.status() !== 201) throw new Error(`upload: ${upload.status()} ${await upload.text()}`);
  const id = (await upload.json()).image.id;
  const approve = await admin.post(`/api/admin/images/${id}/approve`, {
    data: { admin_name: "UI Audit", reason: "Visual audit fixture" },
  });
  if (!approve.ok()) throw new Error(`approve: ${approve.status()} ${await approve.text()}`);
  return id;
}

async function createSession(admin, imageId) {
  const title = `UI Audit ${Date.now()}`;
  const created = await admin.post("/api/admin/sessions", {
    data: { title, ctf_budget: 150, reason: "Visual audit fixture" },
  });
  const id = (await created.json()).session.id;
  await admin.put(`/api/admin/sessions/${id}`, {
    data: {
      title,
      ctf_budget: 150,
      rounds: [{ image_id: imageId, duration_s: 180, multiplier: 1.5 }],
      reason: "Visual audit fixture",
    },
  });
  await admin.post(`/api/admin/sessions/${id}/publish`, { data: { reason: "Visual audit fixture" } });
  return id;
}

async function main() {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH ?? "/usr/bin/chromium",
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  });

  const api = await request.newContext({ baseURL: BASE });
  const adminApi = await request.newContext({ baseURL: BASE });
  const authorApi = await request.newContext({ baseURL: BASE });
  await loginApi(adminApi, "admin");
  await loginApi(authorApi, "author");
  const imageId = await uploadReady(adminApi, authorApi);
  const sessionId = await createSession(adminApi, imageId);

  const loginCtx = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT });
  const loginPage = await loginCtx.newPage();
  await loginPage.goto("/");
  await loginPage.getByRole("heading", { name: "Team sign in" }).waitFor({ timeout: 15_000 });
  await shot(loginPage, "01-login");
  await loginCtx.close();

  const teamCtx = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT });
  await loginBrowser(teamCtx, "team", "team-01");
  const team = await teamCtx.newPage();
  await team.goto("/");
  await team.locator(".player-app").waitFor({ timeout: 20_000 });
  await shot(team, "02-lobby");

  const watcher = await teamCtx.newPage();
  await watcher.goto("/");
  await watcher.locator(".player-app").waitFor({ timeout: 20_000 });

  const stageCtx = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT });
  await loginBrowser(stageCtx, "stage");
  const stage = await stageCtx.newPage();
  await stage.goto("/stage");
  await stage.locator(".stage-view").waitFor({ timeout: 20_000 });
  await shot(stage, "03-stage-lobby");

  await adminApi.post(`/api/admin/sessions/${sessionId}/start`, { data: { reason: "Visual audit fixture" } });
  await team.getByTestId("round-screen").waitFor({ timeout: 30_000 });
  await watcher.getByTestId("round-screen").waitFor({ timeout: 30_000 });
  await sleep(1200);
  await shot(team, "04-round");
  await shot(stage, "05-stage-round");

  await adminApi.post(`/api/admin/sessions/${sessionId}/skip-round`, { data: { reason: "Visual audit fixture" } });
  await team.getByTestId("reveal-screen").waitFor({ timeout: 30_000 });
  await stage.locator(".stage-truth-place").waitFor({ timeout: 15_000 }).catch(() => {});
  await sleep(800);
  await shot(team, "06-reveal");
  await shot(stage, "07-stage-reveal");
  await team.getByTestId("summary-screen").waitFor({ timeout: 45_000 });
  await sleep(500);
  await shot(team, "06b-summary");
  await stage.locator(".stage-complete").waitFor({ timeout: 20_000 }).catch(() => {});
  await shot(stage, "07b-stage-complete");

  const authorCtx = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT });
  await loginBrowser(authorCtx, "author");
  const author = await authorCtx.newPage();
  await author.goto("/contribute");
  await author.getByRole("heading", { name: "Contribute a photo" }).waitFor({ timeout: 20_000 });
  await shot(author, "08-contribute");

  const adminCtx = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT });
  await loginBrowser(adminCtx, "admin");
  const admin = await adminCtx.newPage();
  await admin.goto("/admin");
  await admin.getByRole("heading", { name: "Overview" }).waitFor({ timeout: 20_000 });
  await shot(admin, "09-admin-overview");
  await admin.goto("/admin/workbench");
  await sleep(1000);
  await shot(admin, "10-admin-workbench");
  await admin.goto("/admin/sessions");
  await sleep(800);
  await shot(admin, "11-admin-sessions");
  await admin.goto("/admin/director");
  await sleep(800);
  await shot(admin, "12-admin-director");

  await Promise.all([teamCtx.close(), stageCtx.close(), authorCtx.close(), adminCtx.close()]);
  await Promise.all([api.dispose(), adminApi.dispose(), authorApi.dispose()]);
  await browser.close();
  console.log(JSON.stringify({ out: OUT, sessionId }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
