// Illustrated guide screenshots for the deployed challenge.
// Run from frontend/ against the local Docker stack:
//   BASE_URL=http://localhost:8080 SHOT_DIR=/abs/path node scripts/doc-shots.mjs
import { chromium, request } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const BASE = (process.env.BASE_URL ?? "http://localhost:8080").replace(/\/$/, "");
const OUT = process.env.SHOT_DIR ?? "/tmp/opencode/doc-shots";
const IMAGE = process.env.SHOT_IMAGE ?? "/tmp/opencode/demo-algeria.jpg";
const VIEWPORT = { width: 1440, height: 900 };
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const title = "AlgeriaGuessr · Session 01";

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
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
  console.log(`shot ${name}.png`);
}

async function viewportShot(page, name) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false });
  console.log(`shot ${name}.png`);
}

async function freezeHeader(page) {
  await page.evaluate(() => {
    const header = document.querySelector("header");
    if (header) header.style.position = "static";
  });
}

async function uploadImage(author, { place, suffix, approve, admin }) {
  const bytes = Buffer.concat([fs.readFileSync(IMAGE), Buffer.from(`\ndoc-shot-${suffix}-${Date.now()}`)]);
  const upload = await author.post("/api/contribute/images", {
    multipart: {
      file: { name: `doc-${suffix}.jpg`, mimeType: "image/jpeg", buffer: bytes },
      author: "Atlas Author",
      true_lat: "36.753800",
      true_lng: "3.058800",
      true_year: "1962",
      wilaya: "16",
      place_name: place,
      source_type: "original_photo",
      evidence_notes: "Archive caption and landmark geometry confirm the exact camera position and year.",
      difficulty: "medium",
      rights_confirmed: "true",
    },
  });
  if (upload.status() !== 201) throw new Error(`upload: ${upload.status()} ${await upload.text()}`);
  const id = (await upload.json()).image.id;
  if (approve && admin) {
    const res = await admin.post(`/api/admin/images/${id}/approve`, {
      data: { admin_name: "Demo Organizer", reason: "Illustrated guide fixture" },
    });
    if (!res.ok()) throw new Error(`approve: ${res.status()} ${await res.text()}`);
  }
  return id;
}

async function createSession(admin, imageId) {
  const created = await admin.post("/api/admin/sessions", {
    data: { title, ctf_budget: 150, reason: "Illustrated guide fixture" },
  });
  if (!created.ok()) throw new Error(`create session: ${created.status()} ${await created.text()}`);
  const id = (await created.json()).session.id;
  const updated = await admin.put(`/api/admin/sessions/${id}`, {
    data: {
      title,
      ctf_budget: 150,
      rounds: [{ image_id: imageId, duration_s: 180, multiplier: 1.5 }],
      reason: "Illustrated guide fixture",
    },
  });
  if (!updated.ok()) throw new Error(`update session: ${updated.status()} ${await updated.text()}`);
  const published = await admin.post(`/api/admin/sessions/${id}/publish`, {
    data: { reason: "Illustrated guide fixture" },
  });
  if (!published.ok()) throw new Error(`publish: ${published.status()} ${await published.text()}`);
  return id;
}


async function fillContribution(page, pendingFile) {
  await page.getByTestId("contribute-file").setInputFiles({
    name: "casbah-1962.jpg",
    mimeType: "image/jpeg",
    buffer: fs.readFileSync(pendingFile),
  });
  await page.getByAltText("Selected contribution preview").waitFor({ timeout: 15_000 });
  await page.getByTestId("contribute-author").fill("Atlas Author");
  await page.getByTestId("contribute-year").fill("1962");
  await page.getByTestId("contribute-wilaya").selectOption("16");
  await page.getByTestId("contribute-place").fill("Algiers, Casbah");
  await page.getByTestId("contribute-evidence").fill(
    "The minaret, street geometry and archive caption place this photo in the Casbah in 1962.",
  );
  const map = page.getByTestId("contribute-map");
  await map.waitFor({ timeout: 20_000 });
  await page.waitForFunction(
    () => document.querySelector('[data-testid="contribute-map"]')?.getAttribute("data-loaded") === "true",
    null,
    { timeout: 20_000 },
  );
  await map.click({ position: { x: 190, y: 85 } });
  await page.getByTestId("contribute-rights").check();
}

async function main() {
  if (!fs.existsSync(IMAGE)) throw new Error(`missing demo image: ${IMAGE}`);

  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH ?? "/usr/bin/chromium",
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  });

  const adminApi = await request.newContext({ baseURL: BASE });
  const authorApi = await request.newContext({ baseURL: BASE });
  await loginApi(adminApi, "admin");
  await loginApi(authorApi, "author");

  const readyId = await uploadImage(authorApi, {
    place: "Algiers, Rue Didouche Mourad",
    suffix: "ready",
    approve: true,
    admin: adminApi,
  });
  const sessionId = await createSession(adminApi, readyId);

  // Author portal: fill the real form and leave a pending submission.
  const authorCtx = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT });
  await loginBrowser(authorCtx, "author");
  const author = await authorCtx.newPage();
  await author.goto("/contribute");
  await author.getByRole("heading", { name: "Contribute a photo" }).waitFor({ timeout: 20_000 });
  const pendingFile = path.join(OUT, "pending-upload.jpg");
  fs.writeFileSync(pendingFile, Buffer.concat([fs.readFileSync(IMAGE), Buffer.from(`\ndoc-form-${Date.now()}`)]));
  await fillContribution(author, pendingFile);
  await freezeHeader(author);
  await author.locator(".contribute-form").screenshot({ path: path.join(OUT, "04-author-contribute.png") });
  console.log("shot 04-author-contribute.png");

  // The element screenshot can remount the lazy route; reload and refill before
  // submitting so the acceptance path is exercised on a fresh form.
  await author.reload();
  await author.getByRole("heading", { name: "Contribute a photo" }).waitFor({ timeout: 20_000 });
  await fillContribution(author, pendingFile);
  await author.getByTestId("contribute-submit").click();
  await author.getByText("Accepted · PENDING_REVIEW").waitFor({ timeout: 20_000 });
  await author.waitForTimeout(600);
  await author.locator(".submissions").screenshot({ path: path.join(OUT, "05-author-submissions.png") });
  console.log("shot 05-author-submissions.png");

  // Admin overview and workbench with one pending, one ready.
  const adminCtx = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT });
  await loginBrowser(adminCtx, "admin");
  const admin = await adminCtx.newPage();
  await admin.goto("/admin");
  await admin.getByRole("heading", { name: "Overview" }).waitFor({ timeout: 20_000 });
  await admin.locator('[data-slot="skeleton"]').first().waitFor({ state: "hidden", timeout: 10_000 }).catch(() => {});
  await sleep(700);
  await viewportShot(admin, "06-admin-overview");
  await admin.goto("/admin/workbench");
  await admin.getByRole("heading", { name: "Verification Workbench" }).waitFor({ timeout: 20_000 });
  await admin.locator(".queue-item").first().waitFor({ timeout: 20_000 });
  await sleep(500);
  await viewportShot(admin, "07-admin-workbench");

  // Session builder.
  await admin.goto("/admin/sessions");
  await admin.getByRole("heading", { name: "Sessions" }).waitFor({ timeout: 20_000 });
  await admin.locator(".session-item", { hasText: title }).click();
  await admin.getByText(title, { exact: true }).first().waitFor({ timeout: 10_000 });
  await sleep(500);
  await viewportShot(admin, "08-admin-session-builder");

  // Player and stage lobby, then live round.
  const teamCtx = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT });
  await loginBrowser(teamCtx, "team", "team-01");
  const team = await teamCtx.newPage();
  await team.goto("/");
  await team.locator(".lobby-body").waitFor({ timeout: 20_000 });
  await sleep(700);
  await viewportShot(team, "09-player-lobby");

  const stageCtx = await browser.newContext({ baseURL: BASE, viewport: VIEWPORT });
  await loginBrowser(stageCtx, "stage");
  const stage = await stageCtx.newPage();
  await stage.goto("/stage");
  await stage.locator(".stage-view").waitFor({ timeout: 20_000 });
  await sleep(700);
  await viewportShot(stage, "10-stage-lobby");

  await adminApi.post(`/api/admin/sessions/${sessionId}/start`, { data: { reason: "Illustrated guide fixture" } });
  await team.getByTestId("round-screen").waitFor({ timeout: 30_000 });
  await stage.locator(".stage-round-media img").waitFor({ timeout: 30_000 });
  await sleep(700);
  await viewportShot(team, "11-player-round");
  try {
    const pinMap = team.getByTestId("pin-map");
    const pinBox = await pinMap.boundingBox();
    if (pinBox) {
      await team.mouse.click(pinBox.x + pinBox.width * 0.55, pinBox.y + pinBox.height * 0.45);
      const slider = team.getByTestId("year-slider");
      const sliderBox = await slider.boundingBox();
      if (sliderBox) {
        const ratio = (1962 - 1830) / (2026 - 1830);
        await team.mouse.click(sliderBox.x + 12 + (sliderBox.width - 24) * ratio, sliderBox.y + sliderBox.height / 2);
      }
      await sleep(600);
      await viewportShot(team, "11b-player-round-filled");
    }
  } catch {
    // The empty round screenshot is still usable if the map is not interactive.
  }
  await viewportShot(stage, "12-stage-round");

  await admin.goto("/admin/director");
  await admin.getByRole("heading", { name: "Session control" }).waitFor({ timeout: 20_000 });
  await sleep(1000);
  await viewportShot(admin, "13-admin-director");

  await adminApi.post(`/api/admin/sessions/${sessionId}/skip-round`, { data: { reason: "Illustrated guide fixture" } });
  await team.getByTestId("reveal-screen").waitFor({ timeout: 30_000 });
  await stage.locator(".stage-truth-place").waitFor({ timeout: 20_000 }).catch(() => {});
  await sleep(900);
  await viewportShot(team, "14-player-reveal");
  await viewportShot(stage, "15-stage-reveal");

  await team.getByTestId("summary-screen").waitFor({ timeout: 45_000 });
  await team.locator(".challenge-flag").waitFor({ timeout: 10_000 }).catch(() => {});
  await sleep(700);
  await viewportShot(team, "16-player-summary");
  const flag = team.locator(".challenge-flag");
  if (await flag.count()) {
    await flag.scrollIntoViewIfNeeded();
    await team.waitForTimeout(300);
    await team.screenshot({ path: path.join(OUT, "16b-player-flag.png"), fullPage: false });
    console.log("shot 16b-player-flag.png");
  }
  await stage.locator(".stage-complete").waitFor({ timeout: 20_000 }).catch(() => {});
  await sleep(400);
  await viewportShot(stage, "17-stage-complete");

  await Promise.all([teamCtx.close(), stageCtx.close(), authorCtx.close(), adminCtx.close()]);
  await Promise.all([adminApi.dispose(), authorApi.dispose()]);
  await browser.close();
  fs.unlinkSync(pendingFile);
  console.log(JSON.stringify({ out: OUT, sessionId }));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
