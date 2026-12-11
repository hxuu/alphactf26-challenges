import { expect, test } from "@playwright/test";
import {
  detectCapabilities,
  generatePng,
  newScopedPage,
  type Capabilities,
} from "./helpers";

let caps: Capabilities;

test.beforeAll(async () => {
  caps = await detectCapabilities();
  if (caps.reason) console.warn(`[e2e] ${caps.reason}`);
});

test.describe("U13/U14 · author portal to verified READY pool", () => {
  test("author uploads through /contribute and admin approves it to READY", async ({ browser }) => {
    test.skip(!caps.contribute || !caps.admin, caps.reason || "Contribute/admin APIs unavailable");
    test.setTimeout(180_000);

    const suffix = `${Date.now()}`;
    const placeName = `E2E Test Place ${suffix}`;

    // ---- author upload via the real UI ----
    const author = await newScopedPage(browser, "author");
    await expect(author.page.getByRole("heading", { name: "Contribute a photo" })).toBeVisible({ timeout: 20_000 });
    const png = await generatePng(browser, 1400, 1000);
    await author.page.getByTestId("contribute-file").setInputFiles({
      name: `e2e-${suffix}.png`,
      mimeType: "image/png",
      buffer: png,
    });
    await expect(author.page.getByAltText("Selected contribution preview")).toBeVisible({ timeout: 15_000 });
    await expect(author.page.getByText("1400 × 1000")).toBeVisible();

    await author.page.getByTestId("contribute-author").fill("E2E Author");
    await author.page.getByTestId("contribute-year").fill("1962");
    await author.page.getByTestId("contribute-wilaya").selectOption("250");
    await expect(author.page.getByText("Continent: Europe")).toBeVisible();
    await author.page.getByTestId("contribute-place").fill(placeName);
    await author.page.getByTestId("contribute-evidence").fill(
      "E2E automated evidence: the minaret and square match the 1962 archive caption exactly.",
    );

    // Click the map to set the camera pin.
    const map = author.page.getByTestId("contribute-map");
    await expect(map).toBeVisible({ timeout: 20_000 });
    await expect(map).toHaveAttribute("data-loaded", "true", { timeout: 20_000 });
    await map.click({ position: { x: 330, y: 130 } });
    await expect(author.page.locator(".ag-marker-you")).toBeVisible({ timeout: 10_000 });

    await author.page.getByTestId("contribute-rights").check();
    const uploadResponse = author.page.waitForResponse(
      (response) => response.url().includes("/api/contribute/images") && response.request().method() === "POST",
    );
    await author.page.getByTestId("contribute-submit").click();
    const response = await uploadResponse;
    expect(response.status(), await response.text()).toBe(201);
    await expect(author.page.getByText("Accepted · PENDING_REVIEW")).toBeVisible({ timeout: 10_000 });
    await expect(author.page.getByRole("cell", { name: new RegExp(placeName) })).toBeVisible({ timeout: 15_000 });
    const row = author.page.locator("tr", { hasText: placeName });
    await expect(row.locator(".pill-warn", { hasText: "Pending review" })).toBeVisible();
    await author.context.close();

    // ---- admin approves in the workbench ----
    const admin = await newScopedPage(browser, "admin");
    await admin.page.goto("/admin/workbench");
    await expect(admin.page.getByRole("heading", { name: "Verification Workbench" })).toBeVisible({ timeout: 20_000 });
    const queueItem = admin.page.locator(".queue-item", { hasText: placeName });
    await expect(queueItem).toBeVisible({ timeout: 20_000 });
    await queueItem.click();
    await expect(admin.page.getByRole("heading", { name: placeName })).toBeVisible({ timeout: 15_000 });
    const approveButton = admin.page.getByRole("button", { name: "Approve → READY" }).first();
    await approveButton.click();
    const dialog = admin.page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Approve → READY" }).click();
    await expect(admin.page.locator(".toast-success")).toContainText("Approved → READY", { timeout: 20_000 });

    // ---- READY image is selectable in the Session Builder ----
    await admin.page.goto("/admin/sessions");
    await expect(admin.page.getByRole("heading", { name: "Sessions" })).toBeVisible({ timeout: 20_000 });
    await admin.page.getByRole("button", { name: "New session" }).click();
    await admin.page.getByRole("button", { name: "Add READY image" }).click();
    await admin.page.getByPlaceholder(/Search ready pool/).fill(placeName);
    await expect(admin.page.locator(".ready-card", { hasText: placeName })).toBeVisible({ timeout: 15_000 });
    await admin.page.locator(".ready-card", { hasText: placeName }).click();
    await expect(admin.page.locator(".round-item", { hasText: placeName })).toBeVisible();

    // Creating a DRAFT must persist the rounds added before the first save.
    const sessionTitle = `E2E Session ${suffix}`;
    await admin.page.getByPlaceholder("Session 1 · Evening").fill(sessionTitle);
    await admin.page.getByLabel("CTF budget").fill("120");
    await admin.page.getByPlaceholder(/Added rounds/).fill("E2E create-flow regression");
    await admin.page.getByRole("button", { name: "Save draft" }).click();
    await expect(admin.page.locator(".toast-success")).toContainText("Draft created", { timeout: 20_000 });
    await admin.page.reload();
    await expect(admin.page.getByRole("heading", { name: "Sessions" })).toBeVisible({ timeout: 20_000 });
    await admin.page.locator(".session-item", { hasText: sessionTitle }).click();
    await expect(admin.page.locator(".round-item", { hasText: placeName })).toBeVisible({ timeout: 15_000 });
    await admin.context.close();
  });
});
