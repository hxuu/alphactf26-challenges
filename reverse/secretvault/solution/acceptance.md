# Secretvault - Acceptance Report (private)

Artifact under test: `dist/secretvault.apk`
SHA-256: `3903364a8cd22e82f044baf4a51fab8313f154272c8fdedb12cfd198db41f006`
Package: `club.alphactf.vault` 1.0 (versionCode 1)
Envelope SHA-256: `02db5093784d1c741190727eab99595430f1317148637297cedd498f493579f6`
Flag length: 56 bytes (one zero padding byte in the 96-byte record)
Correct candidate: `d067`; normal UI wrong candidate: `d031`.

Environment: x86_64 Android 16 (API 36) Google Play emulator, JDK 21,
Gradle 8.13, Android Gradle Plugin 8.7.3, build-tools 35.0.0, Frida 17.31.1.

## A. App behavior

| Check | Result | Evidence |
|---|---|---|
| Installs on emulator | PASS | `adb install -r dist/secretvault.apk` |
| Launches offline | PASS | App starts without network permissions or network calls |
| Minimal dark vault screen | PASS | Screenshot: lock glyph, `Vault`, `VAULT LOCKED`, one button |
| No hints/PIN/alternate route | PASS | Single Activity, single Compose screen, no hidden intent or menu |
| `OPEN VAULT` shows generic failure | PASS | Button tap shows only `Unable to open vault.` |
| No flag/record/key/crypto in UI or logcat | PASS | Full flag absent from logcat; UI shows only the generic message |
| Physical device | NOT TESTED | No physical device available in this environment |

## B. APK and static review

| Check | Result | Evidence |
|---|---|---|
| Only the APK is needed | PASS | No backend or external file required |
| Encrypted envelope present | PASS | `assets/vault.dat`, 177 bytes, hash matches answer key |
| Plaintext flag absent | PASS | Full flag absent from all APK members; only `Alphactf{` parser prefix remains |
| Exactly one `DecoderBank` | PASS | JADX shows `club.alphactf.vault.crypto.DecoderBank` |
| 100 methods `d001`..`d100` preserved | PASS | JADX: 100 `public static final byte[] dNNN(byte[])` |
| Every method takes/returns `byte[]` | PASS | Reflection and JADX checks |
| R8 names retained | PASS | `-keep` rules; verified in release APK |
| No challenge native code | PASS | Only standard AndroidX/Compose support libraries; no challenge `.so` |
| No external service | PASS | No network permission, no backend |

## C. Decoder correctness

| Check | Result | Evidence |
|---|---|---|
| All 100 callable in any order | PASS | JVM unit test and live Frida loop |
| Every result exactly 96 bytes | PASS | Unit tests and Frida |
| Exactly one `VLT1` record | PASS | JVM and live Frida identify only `d067` |
| Other 99 deterministic invalid decoys | PASS | Unit tests: repeat calls equal, first byte never `V` |
| No exception across public boundary | PASS | Empty/truncated/random inputs return 96-byte decoys |
| Input arrays not mutated | PASS | Unit tests compare input copies |
| Normal UI uses wrong candidate | PASS | `VaultRepository.openVault` calls `d031` and stays locked |

## D. Frida workflow

| Check | Result | Evidence |
|---|---|---|
| Reference script attaches to live app | PASS | Frida 17.31.1 CLI against Gadget repackage |
| Locates `DecoderBank` | PASS | Java bridge resolves `club.alphactf.vault.crypto.DecoderBank` |
| Reads envelope through repository | PASS | `VaultRepository.readEnvelope(context)` returned 177 bytes |
| Calls all 100 methods in-process | PASS | Loop `d001`..`d100` |
| Handles signed bytes | PASS | `byte & 0xff` conversion |
| Identifies exactly one `VLT1` | PASS | Output: `candidate d067 returned VLT1` |
| Recovers flag | PASS | `Alphactf{farid_farida_frida_frident_lmohim_bsahtek_yhbb}` |
| R8 release DEX tested live | PASS | Gadget repackage of the release APK, same DEX |
| Rooted emulator with frida-server | NOT TESTED | Available image is a Play Store production build; `frida-server` cannot run as root |
| Physical device | NOT TESTED | No device available |
| Gadget best-effort documented | PASS | Gadget workflow used for local live validation |

Frida 17 note: the CLI bundles the Java bridge; raw Python `create_script`
agents need `frida-java-bridge` plus `frida-compile`. Static methods are called
as `Bank[name](input)`; `method.call(null, input)` raises a bridge error.

## E. Robustness and unintended shortcuts

| Check | Result | Evidence |
|---|---|---|
| No flag in logs/crash messages/analytics | PASS | Logcat scan; no flag in APK |
| No `getFlag()`/debug API | PASS | JADX and DEX symbol scan |
| No hidden screen or intent | PASS | Only `MainActivity` is exported |
| No flag in BuildConfig | PASS | BuildConfig has no flag field |
| Wrong candidates indistinguishable | PASS | Same 96-byte length, deterministic decoy, no error details |
| No anti-Frida/anti-debug/root detection | PASS | No such code |
| Works without network | PASS | No network permission; UI does not call network |

## F. Playtest

| Check | Result | Evidence |
|---|---|---|
| Blind Android reversing playtest | NOT TESTED | No external players available |
| Blind general CTF playtest | NOT TESTED | No external players available |

## Pending before release

1. Run the reference script on a rooted emulator or rooted physical device with
   `frida-server` matching the client version.
2. Test on at least one physical Android device.
3. Run two blind playtests and record solve time and friction.
4. Organizer approval of the chosen static flag and author credit.
5. If the flag changes, run `solution/rebuild_release.sh`, update hashes, and
   re-run this report against the new APK.
