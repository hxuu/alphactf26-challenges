# EchoFeed - Build Notes (private, normal login + session bypass)

## Release facts

| Item | Value |
|---|---|
| Package | `com.echofeed` |
| Version | 1.0 (versionCode 1) |
| Min / target / compile SDK | 26 / 35 / 35 |
| APK | `dist/echofeed.apk` |
| Release APK SHA-256 | `fe3aa37543667ee32a501a13c3afeca6f23028cfb80ade6d1f1e70c2aa149400` |
| Endpoint | `https://reverse-echofeed.challs.alphabit.club:9092` |
| Flag SHA-256 | `73196759c2ac5513acf1ef8fe64ba965267dbe2da9a81d48f8a75f11d06c7820` |
| Session secret | `echofeed-session-secret-2026` |
| Session code | `sha256(secret + ":" + lowercase_username)` lowercase hex |
| Alice username | `alice` |
| Alice session code | `2cd1f0c2e888aa4a98d72be19122a04f91e873c46a0856f5ab06f2370c783d07` |
| Login endpoint | `POST /api/v1/auth/login` |
| Normal login | username/email + password |
| Bypass login | username + `session_code` on the same endpoint |
| Tags | `medium`, `rev`, `android` |
| Backend | Go, PostgreSQL 16, per-team databases |
| Platform mode | `rctf2` in production, `local` for development |

## Design

- The visible Android sign-in page is a normal username/email/password form with
  registration. There is no session-code field in the UI.
- The `LoginRequest` DTO contains an optional `session_code` field, and the same
  `/api/v1/auth/login` endpoint accepts it instead of a password.
- The native library contains `SessionCodeBridge.deriveSessionCode(username)` and
  the hardcoded secret. The session code is:
  `sha256(secret + ":" + lowercase_username)` as lowercase hex.
- The player computes Alice's code, logs in as `alice`, and reads the Alice/Marcus
  DM flag.
- Registration, passwords, normal login, feed, search, profiles, follows and
  messages remain.
- Refresh sessions, SQL injection, the migration directory, envelope encryption,
  HKDF, HMAC and the recovery flow are removed.
- Team databases use the `ef4_` prefix for the new schema. Old `ef3_` databases
  are ignored.
- NPC passwords are random and unknown; the seeded Alice account is intended to
  be accessed through the session-code bypass.

## Toolchain

- JDK 21, Gradle 8.13, Android Gradle Plugin 8.7.3
- Kotlin 2.0.21, Compose BOM 2024.12.01
- Android build-tools 35.0.0
- Rust 1.100.0, `jni` 0.21.1 + `sha2`, NDK 27.1.12297006
- Go 1.27 local / 1.24 Alpine deployment image
- PostgreSQL 16 Alpine

## Local verification

- Go tests pass, including the session-code vector for `alice`.
- Rust tests pass with the same session-code vector.
- x86_64 instrumented test passes `SessionCodeBridge.deriveSessionCode("alice")`.
- Normal registration and password login work via the API and the release APK
  sign-in page.
- Session-code login as `alice` works via `/api/v1/auth/login`; wrong codes return
  `401 invalid_credentials`.
- Full local chain passes with `solution/solve.py`: derive the code, log in as
  Alice, open the Marcus conversation, read the flag.
- `solution/verify_release.py` passes: flag absent, session-code DEX clues,
  native secret/JNI symbol in both ABIs, APK signature valid.

## Deployment

The native `kona.yaml` deploys the Go app and the non-root PostgreSQL image.
The app lazily creates one `ef4_<hash>` database and one `ef4_app_<hash>` role
per rCTF team. The flag is seeded into the Alice/Marcus conversation in every
team database. The database uses a bounded `emptyDir`; a restart resets team
data and re-seeds on the next request.

## Deviations

- The static flag is shared across teams by organizer request.
- Team context uses the rCTF token adapter.
- Access tokens are 12 hours; there is no refresh token.
- The release APK is not minified, so the session-code bridge, contract and
  optional `session_code` login field remain readable in JADX.
- Blind playtest and a production solve with a real team token remain pending.
