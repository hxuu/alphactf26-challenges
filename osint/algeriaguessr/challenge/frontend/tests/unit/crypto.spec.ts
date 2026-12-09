import { expect, test } from "@playwright/test";
import { webcrypto } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { base64ToBytes, bytesToBase64, decryptAesGcm } from "../../src/net/crypto";

const { subtle } = webcrypto;

async function encryptFixture(plaintext: Buffer, keyBytes: Buffer, ivBytes: Buffer): Promise<ArrayBuffer> {
  const key = await subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]);
  return subtle.encrypt({ name: "AES-GCM", iv: ivBytes }, key, plaintext);
}

test.describe("AES-256-GCM round image decryption (Go Seal wire format)", () => {
  test("standard base64 key/iv + appended tag decrypts to the exact bytes", async () => {
    const plaintext = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: 64 }, (_, i) => i), 0xff, 0xd9]);
    const keyBytes = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 7 + 3) & 0xff));
    const ivBytes = Buffer.from(Array.from({ length: 12 }, (_, i) => (i * 11 + 1) & 0xff));
    const ciphertext = await encryptFixture(plaintext, keyBytes, ivBytes);

    const decrypted = await decryptAesGcm({
      keyBase64: Buffer.from(keyBytes).toString("base64"),
      ivBase64: Buffer.from(ivBytes).toString("base64"),
      ciphertext,
      mimeType: "image/jpeg",
    });

    expect(Buffer.from(decrypted.bytes).equals(plaintext)).toBe(true);
    expect(decrypted.blob.type).toBe("image/jpeg");
    expect(decrypted.blob.size).toBe(plaintext.length);
  });

  test("standard base64 helpers round-trip binary data", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 255]);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });

  test("a tampered ciphertext is rejected", async () => {
    const keyBytes = webcrypto.getRandomValues(new Uint8Array(32));
    const ivBytes = webcrypto.getRandomValues(new Uint8Array(12));
    const ciphertext = new Uint8Array(
      await encryptFixture(Buffer.from("algeria"), Buffer.from(keyBytes), Buffer.from(ivBytes)),
    );
    ciphertext[0] ^= 0xff;
    await expect(
      decryptAesGcm({
        keyBase64: Buffer.from(keyBytes).toString("base64"),
        ivBase64: Buffer.from(ivBytes).toString("base64"),
        ciphertext,
        mimeType: "image/jpeg",
      }),
    ).rejects.toThrow();
  });

  test("Go cipher.NewGCM → Web Crypto fixture from the backend decrypts exactly", async () => {
    const fixturePath = path.resolve(process.cwd(), "../backend/internal/media/testdata/webcrypto-fixture.json");
    const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8")) as {
      key_b64_std: string;
      iv_b64_std: string;
      ciphertext_b64_std: string;
      plaintext_utf8: string;
    };
    const decrypted = await decryptAesGcm({
      keyBase64: fixture.key_b64_std,
      ivBase64: fixture.iv_b64_std,
      ciphertext: base64ToBytes(fixture.ciphertext_b64_std),
      mimeType: "text/plain",
    });
    expect(new TextDecoder().decode(decrypted.bytes)).toBe(fixture.plaintext_utf8);
  });

  test("wrong key length is rejected before touching Web Crypto", async () => {
    await expect(
      decryptAesGcm({
        keyBase64: Buffer.from([1, 2, 3]).toString("base64"),
        ivBase64: Buffer.from(new Uint8Array(12)).toString("base64"),
        ciphertext: new ArrayBuffer(16),
        mimeType: "image/jpeg",
      }),
    ).rejects.toThrow(/key length/i);
  });
});
