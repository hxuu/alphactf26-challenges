# EchoFeed - Build Notes (private, session-code)

## Release facts

| Item | Value |
|---|---|
| Package | `com.echofeed` |
| Version | 1.0 (versionCode 1) |
| Min / target / compile SDK | 26 / 35 / 35 |
| APK | `dist/echofeed.apk` |
| Release APK SHA-256 | `319e61a5bb7d3b6028ca6354ec5e391a5ede6bc113c8a54f2695266e5695856e` |
| Endpoint | `https://reverse-echofeed.challs.alphabit.club:9092` |
| Flag SHA-256 | `73196759c2ac5513acf1ef8fe64ba965267dbe2da9a81d48f8a75f11d06c7820` |
| Session secret | `echofeed-session-secret-2026` |
| Session code | `sha256(secret + ":" + lowercase_username)` lowercase hex |
| Alice username | `alice` |
| Alice session code | `2cd1f0c2e888aa4a98d72be19122a04f91e873c46a0856f5ab06f2370c783d07` |
| Tags | `medium`, `rev`, `android` |
| Backend | Go, PostgreSQL 16, per-team databases |
| Platform mode | `rctf2` in production, `local` for development |

## Simplifications

- The only login route is `POST /api/v1/auth/session` with `username` and
  `session_code`.
- The session code is derived in the native library from a hardcoded secret and
  the username. Alice's code is enough to log in directly.
- Registration, passwords, refresh sessions, the legacy migration directory,
  SQL injection, envelope encryption/decryption and the recovery flow are gone.
- The app has a single login form (base URL, team token, username, session code).
- The database schema is reduced to users, posts, follows, conversations,
  participants and messages.
- Team databases use the `ef3_` prefix so new teams get the simplified schema.
  Old `ef2_` databases are ignored.
- The Alice/Marcus conversation contains the flag.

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
- Full local chain passes with `solution/solve.py`: derive the code, log in as
  Alice, open the Marcus conversation, read the flag.
- Wrong session code returns `401 invalid_session`; missing team context returns
  `401 unauthorized`.
- The release APK installs, logs in as Alice with the derived code, and shows the
  flag message in Messages.
- `solution/verify_release.py` passes: flag absent, session-code DEX clues,
  native secret/JNI symbol in both ABIs, APK signature valid.

## Deployment

The native `kona.yaml` deploys the Go app and the non-root PostgreSQL image.
The app lazily creates one `ef3_<hash>` database and one `ef3_app_<hash>` role
per rCTF team. The flag is seeded into the Alice/Marcus conversation in every
team database. The database uses a bounded `emptyDir`; a restart resets team
data and re-seeds on the next request.

## Deviations

- The static flag is shared across teams by organizer request.
- Team context uses the rCTF token adapter.
- Access tokens are 12 hours; there is no refresh token.
- The release APK is not minified, so the session-code bridge and contract remain
  directly readable in JADX.
- Blind playtest and a production solve with a real team token remain pending.
