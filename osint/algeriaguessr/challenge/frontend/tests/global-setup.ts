// Fail fast with a clear message when the app under test is not reachable.
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:8080";

export default async function globalSetup() {
  if (process.env.E2E_SKIP_GLOBAL_SETUP === "1") return;
  const probe = `${baseURL.replace(/\/$/, "")}/api/mode`;
  try {
    const response = await fetch(probe, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const body = (await response.json()) as { mode?: string };
    if (body.mode !== "local" && body.mode !== "rctf2") throw new Error("unexpected /api/mode body");
    if (body.mode !== "local") {
      console.warn(`[e2e] PLATFORM_MODE=${body.mode}: local quick-login scenarios will be skipped where inapplicable.`);
    }
  } catch (error) {
    throw new Error(
      `[e2e] Cannot reach ${probe}. Start the stack (make up) or point E2E_BASE_URL at a running app. ${String(error)}`,
    );
  }
}
