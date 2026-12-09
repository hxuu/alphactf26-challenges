import { expect, test } from "@playwright/test";
import { BASE_URL, VIEWPORT, devLogin } from "./helpers";

test.describe("U15 · viewport guard", () => {
  test.use({ viewport: { width: 1100, height: 720 } });

  test("blocks below 1280 px and recovers above it", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Please use a larger window")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/1280px minimum/)).toBeVisible();
    await page.setViewportSize(VIEWPORT);
    await expect(page.getByRole("heading", { name: "Team sign in" })).toBeVisible({ timeout: 10_000 });
  });
});

test.describe("U18 · local-only quick login", () => {
  test("local mode renders the quick-login selector", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Local Dev Quick-Login")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: "Team 01" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Stage Projector" })).toBeVisible();
  });

  test("rctf2 mode completely hides quick-login controls", async ({ page }) => {
    await page.route("**/api/mode", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ mode: "rctf2" }) }),
    );
    await page.route("**/api/me", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ authenticated: false, mode: "rctf2" }),
      }),
    );
    await page.route("**/api/lobby", (route) =>
      route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "unauthorized" }) }),
    );
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Team sign in" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Local Dev Quick-Login")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Team 01" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Stage Projector" })).toHaveCount(0);
    await expect(page.getByText("Local mode")).toHaveCount(0);
  });
});

test.describe("Player session lifecycle", () => {
  test("sign out clears the HttpOnly cookie and returns to the login screen", async ({ browser }) => {
    const context = await browser.newContext({ baseURL: BASE_URL, viewport: VIEWPORT });
    await devLogin(context.request, "team", "team-01");
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.locator(".player-app")).toBeVisible({ timeout: 20_000 });
    await page.locator(".player-signout").click();
    await expect(page.getByRole("heading", { name: "Team sign in" })).toBeVisible({ timeout: 15_000 });
    const me = await page.request.get("/api/me");
    expect((await me.json()).authenticated).toBe(false);
    await context.close();
  });

  test("local quick-login lands on admin and /contribute is public", async ({ page }) => {
    const mode = (await (await page.request.get("/api/mode")).json()) as { mode?: string };
    if (mode.mode !== "local") test.skip(true, "Quick login only exists in local mode");
    await page.goto("/");
    await expect(page.getByText("Local Dev Quick-Login")).toBeVisible({ timeout: 20_000 });
    await page.locator(".quick-login").getByRole("button", { name: "Admin", exact: true }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByText("Admin Console")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible({ timeout: 15_000 });

    // The author portal is public: no token and no quick-login gate.
    await page.goto("/contribute");
    await expect(page.getByRole("heading", { name: "Contribute a photo" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Local Dev Quick-Login")).toHaveCount(0);
  });
});

test.describe("U16 · mute + reduced motion", () => {
  test("S toggles mute, persists across reload, and reduced motion is honoured", async ({ page }) => {
    const context = page.context();
    await devLogin(context.request, "team", "team-01");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.locator(".player-app")).toBeVisible({ timeout: 20_000 });

    // The reduced-motion attribute is set by the surface environment hook.
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.reducedMotion), { timeout: 5000 })
      .toBe("reduce");
    const motion = await page.evaluate(() => {
      const el = document.querySelector(".live-dot");
      if (!el) return null;
      const style = getComputedStyle(el);
      return style.animationDuration;
    });
    if (motion) {
      expect(Number.parseFloat(motion) * (motion.endsWith("ms") ? 1 : 1000)).toBeLessThanOrEqual(200);
    }

    // Focus the page, then mute with the S hotkey.
    await page.locator("body").click({ position: { x: 4, y: 4 } });
    await page.keyboard.press("s");
    await expect.poll(() => page.evaluate(() => localStorage.getItem("ag_muted"))).toBe("1");
    await expect(page.getByRole("button", { name: "Unmute (S)" })).toBeVisible();

    await page.reload();
    await expect(page.locator(".player-app")).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => page.evaluate(() => localStorage.getItem("ag_muted"))).toBe("1");
    await expect(page.getByRole("button", { name: "Unmute (S)" })).toBeVisible();
    expect(BASE_URL).toContain("http");
  });
});
