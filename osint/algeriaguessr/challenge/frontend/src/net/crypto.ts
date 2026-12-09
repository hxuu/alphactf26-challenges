// Browser Web Crypto helpers for the AES-256-GCM encrypted round image.
// Wire format (spec/06 §3): key = 32 bytes, iv = 12 bytes, both standard
// base64; Go gcm.Seal appends the 16-byte tag to the ciphertext; AAD empty.

export function base64ToBytes(base64: string): Uint8Array {
  const normalized = base64.replace(/\s+/g, "");
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export interface DecryptedImage {
  bytes: Uint8Array;
  blob: Blob;
}

export interface DecryptInput {
  keyBase64: string;
  ivBase64: string;
  ciphertext: ArrayBuffer | Uint8Array;
  mimeType: string;
}

/** Decrypts the ciphertext into a typed Blob. No object URL is created here. */
export async function decryptAesGcm({
  keyBase64,
  ivBase64,
  ciphertext,
  mimeType,
}: DecryptInput): Promise<DecryptedImage> {
  const keyBytes = base64ToBytes(keyBase64);
  const iv = base64ToBytes(ivBase64);
  if (keyBytes.length !== 32) throw new Error("Invalid round key length");
  if (iv.length !== 12) throw new Error("Invalid round IV length");
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes as unknown as BufferSource,
    "AES-GCM",
    false,
    ["decrypt"],
  );
  const source = ciphertext instanceof Uint8Array ? ciphertext : new Uint8Array(ciphertext);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource },
    key,
    source as unknown as BufferSource,
  );
  const bytes = new Uint8Array(plain);
  return { bytes, blob: new Blob([bytes], { type: mimeType || "image/jpeg" }) };
}

export async function fetchCiphertext(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const res = await fetch(url, { credentials: "include", cache: "no-store", signal });
  if (!res.ok) throw new Error(`Image download failed (${res.status})`);
  return res.arrayBuffer();
}

export function createObjectUrl(blob: Blob): string {
  return URL.createObjectURL(blob);
}

export function revokeObjectUrl(url: string | null | undefined): void {
  if (!url) return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // already revoked
  }
}
