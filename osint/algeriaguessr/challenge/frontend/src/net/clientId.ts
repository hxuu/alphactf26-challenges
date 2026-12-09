// Per-tab client id. Stored in sessionStorage so every tab owns a distinct
// pilot seat, while an F5 reload preserves the id for the 15 s pilot reclaim.
const STORAGE_KEY = "ag_client_id";

let memoryId: string | null = null;

function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Very old browsers: RFC4122-ish fallback, still unique per tab.
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function getClientId(): string {
  if (memoryId) return memoryId;
  try {
    const existing = window.sessionStorage.getItem(STORAGE_KEY);
    if (existing) {
      memoryId = existing;
      return existing;
    }
    const created = generateId();
    window.sessionStorage.setItem(STORAGE_KEY, created);
    memoryId = created;
    return created;
  } catch {
    memoryId = generateId();
    return memoryId;
  }
}
