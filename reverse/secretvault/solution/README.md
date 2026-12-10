# Secretvault - Solution

**Flag:** `Alphactf{farid_farida_frida_frident_lmohim_bsahtek_yhbb}`

## Idea

The APK contains one encrypted 96-byte record and a `DecoderBank` with 100
public static Java methods, `d001(byte[])` through `d100(byte[])`. Every method
accepts the same envelope bytes and returns 96 bytes. The normal UI path calls
`d031`, which is intentionally the wrong candidate and always displays
`Unable to open vault.`

Exactly one candidate, `d067`, derives the right key material and returns a
valid `VLT1` record. The intended solve is to invoke all 100 methods inside the
running Android process with Frida and look for the record magic.

## Static reconnaissance

1. Open the APK in JADX.
2. Find `club.alphactf.vault.crypto.DecoderBank`. It contains 100 methods with
   the same `([B)[B` JVM descriptor.
3. Find `club.alphactf.vault.VaultRepository.readEnvelope(Context)` and the
   `assets/vault.dat` payload.
4. `VaultRepository.openVault(Context)` calls `DecoderBank.d031`; the UI ignores
   the result and only shows the generic failure.

The recipes are split across `CandidateRecipes` and small byte helpers. There is
no array of 100 finished AES keys. Each candidate derives 32 bytes of IKM from
the deterministic `VaultRuntime` context and passes it to the shared
`VaultEnvelope.openCandidate` routine.

## Runtime solve

Use a rooted Android emulator with a matching Frida server. The reference
environment used Frida 17.31.1.

```bash
adb install -r dist/secretvault.apk
adb shell "su -c '/data/local/tmp/frida-server &'"
frida -U -f club.alphactf.vault -l solution/frida_solve.js
```

The script waits for application startup, reads the envelope through
`VaultRepository.readEnvelope`, creates an independent Java `byte[]` for each
call, converts signed bytes with `byte & 0xff`, and checks for `56 4c 54 31`
(`VLT1`) at offset zero.

> Frida 17 removed the built-in language bridges from raw agents. Load this
> script with the Frida CLI, which still bundles the Java bridge, or compile it
> with `frida-java-bridge` and `frida-compile` before using the Python API.
> Calling a static decoder must use `Bank[name](input)`; the older
> `method.call(null, input)` form raises a Frida bridge error.

Expected output:

```text
[*] envelope bytes: 177
[+] candidate d067 returned VLT1
[+] record: 564c5431010038416c7068616374667b66617269645f6661726964615f66726964615f66726964656e745f6c6d6f68696d5f6273616874656b5f796862627dbdd97b4b36196426984d4a22d0abae59a2cfbaa55854c6179f2d97556941ec3700
[+] flag: Alphactf{farid_farida_frida_frident_lmohim_bsahtek_yhbb}
[*] exactly one candidate matched
```

The flag is 56 bytes, so the 96-byte record has one zero padding byte.

The 96-byte record layout is:

| Field | Size |
|---|---:|
| Magic `VLT1` | 4 |
| Record version `0x01` | 1 |
| Flag length, big-endian | 2 |
| UTF-8 flag | N |
| SHA-256 of the flag bytes | 32 |
| Zero padding | remainder |

The envelope is `version(1) || salt(16) || iv(16) || ciphertext || tag(32)`.
Candidate IKM is run through HKDF-SHA-256 to split a 16-byte AES-CBC key and a
32-byte HMAC-SHA-256 key. The HMAC covers `version || salt || iv || ciphertext`.
Only a valid tag is decrypted and only a valid `VLT1` record is returned;
everything else becomes a deterministic 96-byte decoy.

## Why the normal path cannot succeed

`VaultRepository.openVault` is fixed to `d031`. Its recipe does not match the
envelope, so `VaultEnvelope.openCandidate` returns the decoy and the Compose
screen displays the generic error. There is no hidden PIN, alternate intent,
debug endpoint, `getFlag()`, or `solve()` method.

## Notes

- The challenge is client-side by design. A determined solver can reimplement
  the recipes and envelope format outside Android. Frida is the intended,
  materially easier path because the candidate code runs in the real ART/JCA
  environment.
- The record parser expects the AlphaCTF repository flag wrapper
  `Alphactf{...}`. The original design document used `AlphaCTF{...}`; the
  repository format is authoritative.
