import {
  expect,
  request as playwrightRequest,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";

export const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:8080";
export const VIEWPORT = { width: 1440, height: 900 };

export interface Capabilities {
  lobby: boolean;
  contribute: boolean;
  admin: boolean;
  engine: boolean;
  reason: string;
}

async function respondsWithJson(context: APIRequestContext, path: string): Promise<boolean> {
  try {
    const response = await context.get(path, { timeout: 5000 });
    const contentType = response.headers()["content-type"] ?? "";
    return contentType.includes("application/json");
  } catch {
    return false;
  }
}

/**
 * Probe the REST contract so blocked UI scenarios skip with an explicit reason
 * instead of asserting against placeholder pages.
 */
export async function detectCapabilities(): Promise<Capabilities> {
  const admin = await playwrightRequest.newContext({ baseURL: BASE_URL });
  const author = await playwrightRequest.newContext({ baseURL: BASE_URL });
  const team = await playwrightRequest.newContext({ baseURL: BASE_URL });
  try {
    await admin.post("/api/dev/login", { data: { role: "admin" } });
    await author.post("/api/dev/login", { data: { role: "author" } });
    await team.post("/api/dev/login", { data: { role: "team", team_id: "team-01" } });

    const lobby = await respondsWithJson(team, "/api/lobby");
    const contribute = await respondsWithJson(author, "/api/contribute/images?author=E2E");
    const adminApi = await respondsWithJson(admin, "/api/admin/images?status=PENDING_REVIEW");
    const engine = await respondsWithJson(admin, "/api/admin/live");
    const missing = [
      !lobby ? "GET /api/lobby" : null,
      !contribute ? "GET /api/contribute/images" : null,
      !adminApi ? "GET /api/admin/images" : null,
      !engine ? "GET /api/admin/live" : null,
    ].filter(Boolean);
    return {
      lobby,
      contribute,
      admin: adminApi,
      engine,
      reason: missing.length
        ? `BLOCKED: backend contract endpoints not implemented yet (${missing.join(", ")}).`
        : "",
    };
  } finally {
    await Promise.all([admin.dispose(), author.dispose(), team.dispose()]);
  }
}

export async function newApi(): Promise<APIRequestContext> {
  return playwrightRequest.newContext({ baseURL: BASE_URL });
}

export async function devLogin(context: APIRequestContext, role: "team" | "admin" | "author" | "stage", teamId?: string) {
  let lastStatus = 0;
  // Vite's proxy can reset a connection under a cold/loaded worker; retry the
  // local-only quick login before failing the scenario.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await context.post("/api/dev/login", { data: { role, team_id: teamId } });
      lastStatus = response.status();
      if (response.ok()) return;
    } catch {
      lastStatus = 0;
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  expect(lastStatus, `dev login ${role}${teamId ? `/${teamId}` : ""}`).toBe(200);
}

export async function newTeamPage(
  browser: Browser,
  teamNumber: number,
  viewport = VIEWPORT,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: BASE_URL, viewport });
  const teamId = `team-${String(teamNumber).padStart(2, "0")}`;
  await devLogin(context.request, "team", teamId);
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.locator(".player-app")).toBeVisible({ timeout: 20_000 });
  return { context, page };
}

export async function newScopedPage(
  browser: Browser,
  role: "admin" | "author" | "stage",
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: BASE_URL, viewport: VIEWPORT });
  await devLogin(context.request, role);
  const page = await context.newPage();
  await page.goto(role === "admin" ? "/admin" : role === "author" ? "/contribute" : "/stage");
  return { context, page };
}

/** Generate a deterministic PNG >= 1200 px long edge without binary fixtures. */
export async function generatePng(browser: Browser, width = 1400, height = 1000): Promise<Buffer> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const seed = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const dataUrl = await page.evaluate(
      ({ w, h, seedText }) => {
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("no 2d context");
        const gradient = ctx.createLinearGradient(0, 0, w, h);
        gradient.addColorStop(0, "#0B1B33");
        gradient.addColorStop(0.55, "#0B7A55");
        gradient.addColorStop(1, "#C8962E");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, w, h);
        // Non-deterministic noise so each E2E upload has a unique SHA-256.
        for (let i = 0; i < 220; i += 1) {
          ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.22})`;
          ctx.fillRect(Math.random() * w, Math.random() * h, Math.random() * 24, Math.random() * 24);
        }
        ctx.fillStyle = "rgba(255,255,255,0.9)";
        ctx.font = "60px sans-serif";
        ctx.fillText("AlphaGuesser E2E", 60, h / 2);
        ctx.font = "28px monospace";
        ctx.fillText(seedText, 60, h / 2 + 54);
        return canvas.toDataURL("image/png");
      },
      { w: width, h: height, seedText: seed },
    );
    return Buffer.from(dataUrl.split(",")[1], "base64");
  } finally {
    await context.close();
  }
}

export interface CreatedImage {
  id: string;
  placeName: string;
}

export async function uploadTestImage(author: APIRequestContext, png: Buffer, suffix: string): Promise<CreatedImage> {
  const placeName = `E2E Test Place ${suffix}`;
  const response = await author.post("/api/contribute/images", {
    multipart: {
      file: { name: `e2e-${suffix}.png`, mimeType: "image/png", buffer: png },
      author: "E2E Author",
      true_lat: "48.856600",
      true_lng: "2.352200",
      true_year: "1962",
      wilaya: "250",
      place_name: placeName,
      source_type: "original_photo",
      evidence_notes: "E2E automated evidence proving the exact spot and year.",
      difficulty: "medium",
      rights_confirmed: "true",
    },
    timeout: 30_000,
  });
  expect(response.status(), `upload ${placeName}: ${await response.text()}`).toBe(201);
  const body = (await response.json()) as { image: { id: string } };
  return { id: body.image.id, placeName };
}

export async function approveImage(admin: APIRequestContext, imageId: string) {
  const response = await admin.post(`/api/admin/images/${imageId}/approve`, {
    data: { admin_name: "E2E Admin", reason: "E2E approval for automated acceptance run" },
  });
  expect(response.ok(), `approve ${imageId}: ${await response.text()}`).toBeTruthy();
}

export async function ensureNoLiveSession(admin: APIRequestContext): Promise<void> {
  const response = await admin.get("/api/admin/live");
  if (!response.ok()) return;
  const contentType = response.headers()["content-type"] ?? "";
  if (!contentType.includes("application/json")) return;
  const body = (await response.json()) as {
    session?: { id?: string; state?: string } | null;
    state?: string;
  };
  const session = body.session;
  const state = session?.state ?? body.state;
  if (session?.id && state && !["SESSION_COMPLETE", "VOIDED", "DRAFT", "LOBBY"].includes(state)) {
    await admin.post(`/api/admin/sessions/${session.id}/void`, {
      data: { reason: "E2E cleanup between deterministic acceptance scenarios" },
    });
  }
}

export async function createSession(
  admin: APIRequestContext,
  options: { title: string; imageIds: string[]; durations?: number[]; multipliers?: number[]; budget?: number },
): Promise<string> {
  await ensureNoLiveSession(admin);
  const created = await admin.post("/api/admin/sessions", {
    data: { title: options.title, ctf_budget: options.budget ?? 150, reason: "E2E session setup" },
  });
  expect(created.ok(), `create session: ${await created.text()}`).toBeTruthy();
  const body = (await created.json()) as { session?: { id: string }; id?: string };
  const id = body.session?.id ?? body.id;
  expect(id, "session id").toBeTruthy();

  const rounds = options.imageIds.map((imageId, index) => ({
    image_id: imageId,
    duration_s: options.durations?.[index] ?? 90,
    multiplier: options.multipliers?.[index] ?? 1,
  }));
  const updated = await admin.put(`/api/admin/sessions/${id}`, {
    data: {
      title: options.title,
      ctf_budget: options.budget ?? 150,
      rounds,
      reason: "E2E session rounds",
    },
  });
  expect(updated.ok(), `update session: ${await updated.text()}`).toBeTruthy();

  const published = await admin.post(`/api/admin/sessions/${id}/publish`, {
    data: { reason: "E2E publish" },
  });
  expect(published.ok(), `publish: ${await published.text()}`).toBeTruthy();
  return id as string;
}

export async function startSession(admin: APIRequestContext, sessionId: string) {
  const response = await admin.post(`/api/admin/sessions/${sessionId}/start`, {
    data: { reason: "E2E start" },
  });
  expect(response.ok(), `start: ${await response.text()}`).toBeTruthy();
}

export async function waitForRound(page: Page) {
  await expect(page.getByTestId("round-screen")).toBeVisible({ timeout: 25_000 });
}

export async function waitForReveal(page: Page) {
  await expect(page.getByTestId("reveal-screen")).toBeVisible({ timeout: 30_000 });
}

/** Click the center of a MapLibre canvas and wait for the pin to appear. */
export async function clickMap(page: Page, testId: string, xRatio = 0.52, yRatio = 0.48) {
  const map = page.getByTestId(testId);
  await expect(map).toBeVisible({ timeout: 20_000 });
  await expect(map).toHaveAttribute("data-loaded", "true", { timeout: 20_000 });
  // The MapLibre load event can race the first user click on a cold map.
  await page.waitForTimeout(250);
  const box = await map.boundingBox();
  if (!box) throw new Error(`map ${testId} has no bounding box`);
  await map.click({ position: { x: box.width * xRatio, y: box.height * yRatio } });
  await page.waitForTimeout(150);
}

export async function chooseYear(page: Page, year: number) {
  const slider = page.getByTestId("year-slider");
  await expect(slider).toBeVisible();
  const box = await slider.boundingBox();
  if (!box) throw new Error("year slider has no bounding box");
  // Range input maps [1830..2026] across the thumb travel, inset by the thumb.
  const min = 1830;
  const max = 2026;
  const ratio = (year - min) / (max - min);
  await page.mouse.click(box.x + 12 + (box.width - 24) * ratio, box.y + box.height / 2);
  await expect(page.getByTestId("year-value")).toHaveText(String(year), { timeout: 3000 });
}
