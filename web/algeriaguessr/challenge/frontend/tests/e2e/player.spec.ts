import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import {
  approveImage,
  chooseYear,
  clickMap,
  createSession,
  detectCapabilities,
  devLogin,
  generatePng,
  newApi,
  newScopedPage,
  newTeamPage,
  startSession,
  uploadTestImage,
  waitForReveal,
  waitForRound,
  type Capabilities,
} from "./helpers";

let caps: Capabilities;
let readyImageA: string;
let readyImageB: string;
let placeA: string;
let placeB: string;
let setupError: string | null = null;

test.beforeAll(async ({ browser }) => {
  caps = await detectCapabilities();
  if (!caps.engine || !caps.contribute || !caps.admin) {
    setupError = caps.reason || "Session engine unavailable";
    return;
  }
  try {
    const author = await newApi();
    const admin = await newApi();
    await devLogin(author, "author");
    await devLogin(admin, "admin");
    const png = await generatePng(browser, 1400, 1000);
    const png2 = await generatePng(browser, 1400, 1000);
    const suffix = `R${Date.now()}`;
    const imageA = await uploadTestImage(author, png, `${suffix}A`);
    const imageB = await uploadTestImage(author, png2, `${suffix}B`);
    await approveImage(admin, imageA.id);
    await approveImage(admin, imageB.id);
    readyImageA = imageA.id;
    readyImageB = imageB.id;
    placeA = imageA.placeName;
    placeB = imageB.placeName;
    await author.dispose();
    await admin.dispose();
  } catch (error) {
    setupError = `Setup failed: ${String(error)}`;
  }
  console.log(`[e2e] player setup: caps=${JSON.stringify({ engine: caps.engine, contribute: caps.contribute, admin: caps.admin })} error=${setupError} A=${placeA} B=${placeB}`);
});

function skipIfBlocked() {
  test.skip(Boolean(setupError), setupError ?? "Backend session engine not available");
}

interface RoundSetup {
  admin: APIRequestContext;
  page: Page;
  context: Awaited<ReturnType<Browser["newContext"]>>;
  sessionId: string;
  close: () => Promise<void>;
}

async function startRound(browser: Browser, teamNumber = 1, duration = 90): Promise<RoundSetup> {
  const admin = await newApi();
  await devLogin(admin, "admin");
  const title = `E2E Round ${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const sessionId = await createSession(admin, {
    title,
    imageIds: [readyImageA],
    durations: [duration],
  });
  await startSession(admin, sessionId);
  const team = await newTeamPage(browser, teamNumber);
  // Ignore any stale session broadcast: wait until this page is showing the
  // session this test just started, then wait for round_go.
  await expect(team.page.getByTestId("session-chip")).toContainText(title, { timeout: 25_000 });
  await waitForRound(team.page);
  return {
    admin,
    page: team.page,
    context: team.context,
    sessionId,
    close: async () => {
      await team.context.close();
      await admin.dispose();
    },
  };
}

async function ensurePilot(page: Page) {
  const pilot = page.locator(".role-chip.is-pilot");
  const takeOver = page.getByTestId("take-over");
  // The seat snapshot can arrive a beat after round_go; wait for either state
  // before deciding whether a claim is needed.
  await expect
    .poll(
      async () => {
        if (await pilot.isVisible().catch(() => false)) return "pilot";
        if (await takeOver.isVisible().catch(() => false)) {
          await takeOver.click();
          return "claiming";
        }
        return "waiting";
      },
      { timeout: 15_000, intervals: [250, 400, 600] },
    )
    .toBe("pilot");
  await expect(pilot).toBeVisible({ timeout: 10_000 });
}

test.describe("U1–U8 · synchronized player round", () => {
  test("U1 · clicking the map drops the pin immediately", async ({ browser }) => {
    skipIfBlocked();
    test.setTimeout(120_000);
    const round = await startRound(browser, 1);
    try {
      await ensurePilot(round.page);
      await clickMap(round.page, "pin-map");
      await expect(round.page.locator(".ag-marker-you")).toBeVisible({ timeout: 5000 });
      await expect(round.page.getByTestId("year-slider")).toHaveAttribute("aria-valuetext", "No year chosen");
      await expect(round.page.getByTestId("submit-button")).toBeDisabled();
    } finally {
      await round.close();
    }
  });

  test("U2 · clicking the midpoint commits 1928 and enables Submit", async ({ browser }) => {
    skipIfBlocked();
    test.setTimeout(120_000);
    const round = await startRound(browser, 2);
    try {
      await ensurePilot(round.page);
      await clickMap(round.page, "pin-map");
      const slider = round.page.getByTestId("year-slider");
      const box = await slider.boundingBox();
      if (!box) throw new Error("no slider box");
      // Midpoint of 1830..2026 without dragging.
      await round.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(round.page.getByTestId("year-value")).toHaveText("1928");
      await expect(round.page.getByTestId("submit-button")).toBeEnabled();
    } finally {
      await round.close();
    }
  });

  test("U3 · Enter submits optimistically and locks the round", async ({ browser }) => {
    skipIfBlocked();
    test.setTimeout(120_000);
    const round = await startRound(browser, 3);
    try {
      await ensurePilot(round.page);
      await clickMap(round.page, "pin-map");
      await chooseYear(round.page, 1962);
      await round.page.locator(".round-strip-title").click();
      await round.page.keyboard.press("Enter");
      await expect(round.page.getByTestId("submitted-lock")).toBeVisible({ timeout: 5000 });
      await expect(round.page.getByTestId("submit-button")).toHaveText("Submitted ✓");
      await expect(round.page.getByTestId("submit-button")).toBeDisabled();
    } finally {
      await round.close();
    }
  });

  test("U4 · a rejected submit rolls back with the server reason", async ({ browser }) => {
    skipIfBlocked();
    test.setTimeout(120_000);
    const admin = await newApi();
    await devLogin(admin, "admin");
    const sessionId = await createSession(admin, {
      title: `E2E Reject ${Date.now()}`,
      imageIds: [readyImageA],
      durations: [90],
    });

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await devLogin(context.request, "team", "team-04");
    let injected = false;
    await context.routeWebSocket(
      (url) => url.pathname === "/ws",
      (ws) => {
        const server = ws.connectToServer();
        ws.onMessage((raw) => {
          const text = typeof raw === "string" ? raw : raw.toString();
          try {
            const frame = JSON.parse(text) as { type?: string; data?: { request_id?: string } };
            if (!injected && frame.type === "submit" && frame.data?.request_id) {
              injected = true;
              ws.send(
                JSON.stringify({
                  v: 2,
                  type: "error",
                  seq: 1,
                  ts: Date.now(),
                  data: {
                    code: "late_submit",
                    message: "Round closed before the submit arrived",
                    request_id: frame.data.request_id,
                  },
                }),
              );
              return;
            }
          } catch {
            // non-JSON frames are not part of the contract
          }
          server.send(text);
        });
      },
    );

    const page = await context.newPage();
    await page.goto("/");
    await expect(page.locator(".player-app")).toBeVisible({ timeout: 20_000 });
    await startSession(admin, sessionId);
    await waitForRound(page);
    try {
      await ensurePilot(page);
      await clickMap(page, "pin-map");
      await chooseYear(page, 1962);
      await page.getByTestId("submit-button").click();
      await expect(page.locator(".toast-error")).toContainText("Round closed before the submit arrived", {
        timeout: 6000,
      });
      await expect(page.getByTestId("submit-button")).toBeEnabled();
      await expect(page.getByTestId("submit-button")).toHaveText("Submit guess");
      expect(injected).toBe(true);
    } finally {
      await context.close();
      await admin.dispose();
    }
  });

  test("U5 · M opens the floating map without reflowing the image or losing zoom", async ({ browser }) => {
    skipIfBlocked();
    test.setTimeout(120_000);
    const round = await startRound(browser, 5);
    try {
      await ensurePilot(round.page);
      await clickMap(round.page, "pin-map");
      await round.page.getByRole("button", { name: "Zoom in (+)" }).click();
      await round.page.getByRole("button", { name: "Zoom in (+)" }).click();
      await round.page.waitForTimeout(220);
      const before = await round.page.getByTestId("round-image").evaluate((img) => ({
        zoom: img.getAttribute("data-zoom"),
        transform: (img.parentElement as HTMLElement).style.transform,
        rect: img.getBoundingClientRect().toJSON(),
      }));
      await round.page.keyboard.press("m");
      await expect(round.page.getByTestId("map-overlay")).toBeVisible({ timeout: 3000 });
      const after = await round.page.getByTestId("round-image").evaluate((img) => ({
        zoom: img.getAttribute("data-zoom"),
        transform: (img.parentElement as HTMLElement).style.transform,
        rect: img.getBoundingClientRect().toJSON(),
      }));
      expect(after.zoom).toBe(before.zoom);
      expect(after.transform).toBe(before.transform);
      expect(Math.round(after.rect.width)).toBe(Math.round(before.rect.width));
      expect(Math.round(after.rect.height)).toBe(Math.round(before.rect.height));
      await round.page.keyboard.press("Escape");
      await expect(round.page.getByTestId("map-overlay")).toHaveCount(0);
    } finally {
      await round.close();
    }
  });

  test("U6 · timer turns warn at 10 s and danger+pulse at 5 s", async ({ browser }) => {
    skipIfBlocked();
    test.setTimeout(150_000);
    const round = await startRound(browser, 6, 30);
    try {
      const timer = round.page.getByTestId("round-timer");
      await expect(timer).toHaveClass(/is-warn/, { timeout: 25_000 });
      await expect(timer).toHaveClass(/is-danger/, { timeout: 8000 });
      const animation = await timer.evaluate((element) => getComputedStyle(element).animationName);
      expect(animation).not.toBe("none");
    } finally {
      await round.close();
    }
  });

  test("U7 · reveal shows truth, your pin, score and live leaderboard", async ({ browser }) => {
    skipIfBlocked();
    test.setTimeout(150_000);
    const round = await startRound(browser, 7);
    try {
      await ensurePilot(round.page);
      await clickMap(round.page, "pin-map");
      await chooseYear(round.page, 1962);
      await round.page.getByTestId("submit-button").click();
      await expect(round.page.getByTestId("submitted-lock")).toBeVisible({ timeout: 6000 });
      const skip = await round.admin.post(`/api/admin/sessions/${round.sessionId}/skip-round`, {
        data: { reason: "E2E reveal" },
      });
      expect(skip.ok()).toBeTruthy();
      await waitForReveal(round.page);
      await expect(round.page.locator(".ag-marker-truth")).toBeVisible();
      await expect(round.page.locator(".ag-marker-you")).toBeVisible();
      await expect(round.page.locator(".reveal-truth-strip")).toContainText(placeA);
      await expect(round.page.getByText("Weighted round score")).toBeVisible();
      await expect(round.page.getByTestId("leaderboard")).toBeVisible();
      await expect(round.page.locator(".reveal-progress")).toBeVisible();
    } finally {
      await round.close();
    }
  });

  test("U8 · session complete renders podium, conversion and per-round table", async ({ browser }) => {
    skipIfBlocked();
    test.setTimeout(240_000);
    const admin = await newApi();
    await devLogin(admin, "admin");
    const sessionId = await createSession(admin, {
      title: `E2E Complete ${Date.now()}`,
      imageIds: [readyImageA, readyImageB],
      durations: [30, 30],
    });
    await startSession(admin, sessionId);
    const team = await newTeamPage(browser, 8);
    try {
      await waitForRound(team.page);
      await expect(team.page.getByTestId("submitted-progress")).toBeVisible();
      await admin.post(`/api/admin/sessions/${sessionId}/skip-round`, { data: { reason: "E2E skip 1" } });
      await waitForReveal(team.page);
      await waitForRound(team.page);
      await admin.post(`/api/admin/sessions/${sessionId}/skip-round`, { data: { reason: "E2E skip 2" } });
      await expect(team.page.getByTestId("summary-screen")).toBeVisible({ timeout: 40_000 });
      await expect(team.page.getByText("Session podium")).toBeVisible();
      await expect(team.page.locator(".session-score-card")).toContainText("Session score");
      await expect(team.page.locator(".rounds-summary")).toContainText("Round breakdown");
      await expect(team.page.locator(".updated-score")).toContainText("Updated CTF score");
      await team.page.getByTestId("back-to-lobby").click();
      await expect(team.page.locator(".lobby-body")).toBeVisible({ timeout: 10_000 });
      expect(placeB).toContain("E2E Test Place");
    } finally {
      await team.context.close();
      await admin.dispose();
    }
  });
});

test.describe("U9–U11 · multi-tab pilot seat", () => {
  test("U9 · teammate tab watches the live pilot pin and year", async ({ browser }) => {
    skipIfBlocked();
    test.setTimeout(150_000);
    const round = await startRound(browser, 9);
    try {
      await ensurePilot(round.page);
      const watcher = await round.context.newPage();
      await watcher.goto("/");
      await expect(watcher.getByTestId("round-screen")).toBeVisible({ timeout: 20_000 });
      await expect(watcher.locator(".role-chip", { hasText: "Watching" })).toBeVisible();
      await clickMap(round.page, "pin-map");
      await expect(watcher.locator(".ag-marker-you")).toBeVisible({ timeout: 8000 });
      await chooseYear(round.page, 1962);
      await expect(watcher.getByTestId("year-value")).toHaveText("1962", { timeout: 8000 });
    } finally {
      await round.close();
    }
  });

  test("U10 · Hand Off promotes a watcher with the draft restored", async ({ browser }) => {
    skipIfBlocked();
    test.setTimeout(150_000);
    const round = await startRound(browser, 10);
    try {
      await ensurePilot(round.page);
      await clickMap(round.page, "pin-map");
      await chooseYear(round.page, 1962);
      const watcher = await round.context.newPage();
      await watcher.goto("/");
      await expect(watcher.getByTestId("round-screen")).toBeVisible({ timeout: 20_000 });
      await round.page.locator(".role-handoff").click();
      const takeOver = watcher.getByTestId("take-over");
      await expect(takeOver).toBeVisible({ timeout: 8000 });
      await takeOver.click();
      await expect(watcher.locator(".role-chip.is-pilot")).toBeVisible({ timeout: 8000 });
      await expect(watcher.getByTestId("year-value")).toHaveText("1962", { timeout: 8000 });
    } finally {
      await round.close();
    }
  });

  test("U11b · reload while PAUSED recovers the photo on resume", async ({ browser }) => {
    skipIfBlocked();
    test.setTimeout(180_000);
    const round = await startRound(browser, 12);
    try {
      await ensurePilot(round.page);
      await expect(round.page.getByTestId("round-image")).toBeVisible({ timeout: 15_000 });
      const pause = await round.admin.post(`/api/admin/sessions/${round.sessionId}/pause`, {
        data: { reason: "E2E paused reconnect" },
      });
      expect(pause.ok()).toBeTruthy();
      await round.page.reload();
      await waitForRound(round.page);
      const resume = await round.admin.post(`/api/admin/sessions/${round.sessionId}/resume`, {
        data: { reason: "E2E resume after reload" },
      });
      expect(resume.ok()).toBeTruthy();
      await expect(round.page.locator(".role-chip.is-pilot")).toBeVisible({ timeout: 15_000 });
      await expect(round.page.getByTestId("round-image")).toBeVisible({ timeout: 15_000 });
    } finally {
      await round.close();
    }
  });

  test("U11 · closing the pilot tab shows the 15 s hold, then Take Over", async ({ browser }) => {
    skipIfBlocked();
    test.setTimeout(180_000);
    const round = await startRound(browser, 11);
    try {
      await ensurePilot(round.page);
      const watcher = await round.context.newPage();
      await watcher.goto("/");
      await expect(watcher.getByTestId("round-screen")).toBeVisible({ timeout: 20_000 });
      await round.page.close();
      const banner = watcher.getByTestId("pilot-hold-banner");
      await expect(banner).toBeVisible({ timeout: 8000 });
      await expect(banner).toContainText(/seat held for \d+s/i);
      await expect(watcher.getByTestId("take-over")).toBeVisible({ timeout: 20_000 });
      await watcher.getByTestId("take-over").click();
      await expect(watcher.locator(".role-chip.is-pilot")).toBeVisible({ timeout: 8000 });
    } finally {
      await round.close();
    }
  });
});

test.describe("U12 · stage projector", () => {
  test("shows the decrypted photo and zero truth, then the all-pins reveal", async ({ browser }) => {
    skipIfBlocked();
    test.setTimeout(180_000);
    const admin = await newApi();
    await devLogin(admin, "admin");
    const sessionId = await createSession(admin, {
      title: `E2E Stage ${Date.now()}`,
      imageIds: [readyImageA],
      durations: [60],
    });
    const stage = await newScopedPage(browser, "stage");
    try {
      await expect(stage.page.locator(".stage-view")).toBeVisible({ timeout: 20_000 });
      // Bootstrap via GET /api/lobby must populate the projector standings even
      // though WS lobby_state intentionally carries no leaderboard.
      await expect(stage.page.locator(".stage-lobby-board .stage-lb-row").first()).toBeVisible({ timeout: 15_000 });
      await startSession(admin, sessionId);
      await expect(stage.page.locator(".stage-round-media img")).toBeVisible({ timeout: 30_000 });
      await expect(stage.page.locator(".stage-timer")).toBeVisible();
      await expect(stage.page.locator(".stage-progress-count")).toContainText("teams submitted");
      // Zero truth before reveal.
      await expect(stage.page.getByText(placeA)).toHaveCount(0);
      await expect(stage.page.locator(".ag-marker-truth")).toHaveCount(0);
      await admin.post(`/api/admin/sessions/${sessionId}/skip-round`, { data: { reason: "E2E stage reveal" } });
      await expect(stage.page.locator(".stage-truth-place")).toContainText(placeA, { timeout: 20_000 });
      await expect(stage.page.locator(".stage-truth-year")).toHaveText("1962");
      await expect(stage.page.locator(".stage-map")).toBeVisible();
      await expect(stage.page.locator(".stage-complete")).toBeVisible({ timeout: 30_000 });
      await expect(stage.page.locator(".stage-podium-slot").first()).toBeVisible();
      await expect(stage.page.locator(".stage-standings")).toContainText("Team");
    } finally {
      await stage.context.close();
      await admin.dispose();
    }
  });
});
