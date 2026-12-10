# EchoFeed - Build Notes (private, simplified)

## Release facts

| Item | Value |
|---|---|
| Package | `com.echofeed` |
| Version | 1.0 (versionCode 1) |
| Min / target / compile SDK | 26 / 35 / 35 |
| APK | `dist/echofeed.apk` |
| Release APK SHA-256 | `04a6139e657fcb1618f7a56e9025c4fe69ce8c80b1ea0f0261498fae6c77143f` |
| Endpoint | `https://reverse-echofeed.challs.alphabit.club:9092` |
| Flag SHA-256 | `73196759c2ac5513acf1ef8fe64ba965267dbe2da9a81d48f8a75f11d06c7820` |
| Legacy root secret | `c34bb39061b67939fcd7f45e41f5f74181c1dbda62f59c9787911ecbcd294a34` |
| Envelope cipher | AES-256-GCM |
| Envelope key | root secret directly (32 bytes) |
| Envelope layout | `EMB1` + nonce(12) + ciphertext(57) + tag(16) |
| Recovery proof | recovery seed as lowercase hex |
| Native ABIs | `arm64-v8a`, `x86_64` |
| Backend | Go, PostgreSQL 16, per-team databases |
| Platform mode | `rctf2` in production, `local` for development |
| Tags | `medium`, `rev`, `android` |

## Simplifications

- The legacy directory is now parameterized and returns `envelope_b64` directly.
  The SQL injection, boolean oracle and `legacy_reader` role were removed.
- The envelope key is the embedded root secret directly. HKDF was removed.
- AES-256-GCM uses no AAD. The envelope still has the `EMB1` magic and a
  12-byte nonce / 16-byte tag.
- The recovery proof is the 32-byte recovery seed as lowercase hex. HMAC and
  the date window were removed.
- The recovery-completion flaw remains: a fabricated request UUID is accepted
  because the pending-transaction state is not checked.
- Team databases now use the `ef2_` prefix so new teams receive the simplified
  envelope format. Old `ef_` databases from the previous build are ignored.

## Toolchain

- JDK 21, Gradle 8.13, Android Gradle Plugin 8.7.3
- Kotlin 2.0.21, Compose BOM 2024.12.01
- Android build-tools 35.0.0
- Rust 1.100.0, `jni` 0.21.1, NDK 27.1.12297006
- Go 1.27 local / 1.24 Alpine deployment image
- PostgreSQL 16 Alpine

## Local verification

- Go crypto tests pass: root-secret key vector, AES-GCM envelope vector, seed
  proof, tamper rejection.
- Rust tests pass with the same key/proof vectors; both ABIs are built.
- x86_64 instrumented test passes `deriveEnvelopeKey` and
  `makeRecoveryProof` against the cross-language vectors.
- Full local chain passes with `solution/solve.py`: register, direct directory
  fetch of `envelope_b64`, AES-GCM decrypt, seed-hex proof, fabricated request,
  Alice login, Alice/Marcus DM, flag.
- The directory is parameterized; a SQL-looking filter returns no rows.
- Cross-team isolation: team-01 and team-02 receive different Alice UUIDs and
  envelopes; wrong-team proofs fail.
- Wrong recovery proof returns `400 recovery_failed`.
- Ordinary API flows and the Android UI are unchanged.
- `solution/verify_release.py` passes: flag absent, dormant DEX clues present,
  root secret/JNI symbols present in both ABIs, APK signature valid.

## Deployment

The native `kona.yaml` deploys the Go app and the non-root PostgreSQL image.
The app lazily creates one `ef2_<hash>` database and one `ef2_app_<hash>` role
per rCTF team. The flag is seeded into the Alice/Marcus conversation in every
team database. The database uses a bounded `emptyDir`; a pod restart resets
team data and re-seeds on the next request.

## Deviations

- The static flag is shared across teams by organizer request.
- Team context uses the rCTF token adapter.
- Access tokens are 30 minutes; refresh sessions are 30 days.
- The release APK is not minified, so the dormant package and JNI names remain
  directly readable in JADX.
- Blind playtest and a production solve with a real team token remain pending.
