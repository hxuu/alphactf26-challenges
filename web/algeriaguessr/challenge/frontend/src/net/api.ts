export type Mode = "local" | "rctf2";

export interface ApiErrorBody {
  error?: string;
  message?: string;
  fields?: Record<string, string>;
}

export class ApiError extends Error {
  status: number;
  code: string;
  fields: Record<string, string>;

  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

function parseBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function toApiError(status: number, body: unknown): ApiError {
  if (typeof body === "string" && /^\s*</.test(body)) {
    return new ApiError(404, "not_found", "This endpoint is not available yet");
  }
  const obj = (typeof body === "object" && body !== null ? body : {}) as ApiErrorBody;
  const fields =
    typeof obj.fields === "object" && obj.fields !== null
      ? Object.fromEntries(
          Object.entries(obj.fields).map(([key, value]) => [key, typeof value === "string" ? value : String(value)]),
        )
      : {};
  return new ApiError(
    status,
    typeof obj.error === "string" ? obj.error : "http_error",
    typeof obj.message === "string" ? obj.message : `Request failed (${status})`,
    fields,
  );
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(path, { ...init, headers, credentials: "include" });
  const text = await res.text();
  const body = parseBody(text);
  if (!res.ok) throw toApiError(res.status, body);
  if (typeof body === "string" && /^\s*</.test(body)) throw toApiError(404, body);
  return body as T;
}

/**
 * Multipart upload helper. Never sets Content-Type manually: the browser adds
 * the multipart boundary. Server `422` field errors surface as `ApiError.fields`.
 */
export async function apiForm<T>(path: string, form: FormData, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { ...init, method: init.method ?? "POST", body: form, credentials: "include" });
  const text = await res.text();
  const body = parseBody(text);
  if (!res.ok) throw toApiError(res.status, body);
  if (typeof body === "string" && /^\s*</.test(body)) throw toApiError(404, body);
  return body as T;
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "duplicate_image") return "This exact photo has already been uploaded.";
    return err.message;
  }
  return err instanceof Error ? err.message : "Something went wrong";
}

/** Resolve a server-relative media URL against the page origin, preserving mapped ports. */
export function resolveMediaUrl(relative: string): string {
  return new URL(relative, window.location.origin).toString();
}

/**
 * Derive the WebSocket URL from an origin-like value. Preserves an explicit
 * mapped port and upgrades https -> wss, http -> ws. No host is hard-coded.
 */
export function deriveWsUrl(
  base: { protocol: string; host: string },
  path = "/ws",
  query: Record<string, string> = {},
): string {
  const proto = base.protocol === "https:" ? "wss:" : "ws:";
  const url = new URL(`${proto}//${base.host}${path}`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return url.toString();
}

/** Browser WebSocket URL derived from window.location.origin. */
export function wsUrl(path = "/ws", query: Record<string, string> = {}): string {
  return deriveWsUrl(window.location, path, query);
}

/** Absolute same-origin URL for a known path (glyphs, tiles, RTL plugin). */
export function sameOriginUrl(path: string): string {
  return new URL(path, window.location.origin).toString();
}

export function formatCtfPoints(points: number): string {
  return `${points.toLocaleString("en-US")} / 500`;
}
