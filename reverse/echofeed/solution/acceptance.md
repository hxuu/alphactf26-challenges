# EchoFeed - Acceptance Report (private, session-code)

Artifact: `dist/echofeed.apk`
SHA-256: `319e61a5bb7d3b6028ca6354ec5e391a5ede6bc113c8a54f2695266e5695856e`

Environment: x86_64 Android 16 emulator, Go 1.27 local / 1.24 Docker, Rust 1.100,
NDK 27.1, PostgreSQL 16, JDK 21, Gradle 8.13.

## A. Build and client

| Check | Result | Evidence |
|---|---|---|
| Go backend builds and tests | PASS | `go test ./...` |
| Rust tests and session-code vector | PASS | `cargo test` |
| Both native ABIs packaged | PASS | `lib/arm64-v8a`, `lib/x86_64` |
| Release APK installs | PASS | installed on x86_64 emulator |
| Native library loads | PASS | logcat load of `libechofeed_legacy.so` |
| JNI session-code vector | PASS | x86_64 instrumented test, 2/2 passed |
| App login as Alice | PASS | session code typed into the release APK |
| Feed, search, profile, follow, messages | PASS | release APK UI |
| Flag visible after Alice login | PASS | Messages shows the Marcus DM flag |
| Wrong session code rejected | PASS | 401 `invalid_session` |
| Missing team token rejected | PASS | 401 `invalid team context` |
| Flag absent from APK | PASS | `verify_release.py` |

## B. Session-code derivation

| Check | Result | Evidence |
|---|---|---|
| Bridge discoverable in JADX | PASS | `SessionCodeBridge.deriveSessionCode` |
| Contract hints discoverable | PASS | `SessionCodeContract` (SHA-256, username, hex) |
| Native secret present | PASS | `echofeed-session-secret-2026` in both ABIs |
| JNI symbol present | PASS | `Java_com_echofeed_session_SessionCodeBridge_deriveSessionCode` |
| Alice code vector | PASS | Go, Rust and Android tests match `2cd1f0...` |
| Case-insensitive username | PASS | `ALICE` and `alice` produce the same code |

## C. Team isolation

| Check | Result | Evidence |
|---|---|---|
| Separate team databases | PASS | lazy `ef3_<hash>` databases per team token |
| Different NPC data per team | PASS | team-01 and team-02 are separate databases |
| Missing/invalid team context fails closed | PASS | 401 before DB access |
| Session code shared across teams | PASS | logs in as `alice` in the requesting team's DB |

## D. Ordinary API

| Check | Result | Evidence |
|---|---|---|
| Login route accepts session code | PASS | `POST /api/v1/auth/session` |
| Message reads/sends require participant | PASS | nonparticipant forbidden; empty conversation list |
| No registration/password/recovery routes | PASS | source review |
| No SQL injection surface | PASS | session login and search use placeholders |
| No SQL/stack/internal diagnostics | PASS | generic error shapes |

## E. Flag

| Check | Result | Evidence |
|---|---|---|
| Alice/Marcus conversation contains flag | PASS | seed and local/app solve |
| Non-Alice account cannot read it | PASS | separate account conversation list empty |
| Alice login reveals DM | PASS | release APK screenshot / local solve |
| Flag absent from APK | PASS | `verify_release.py` |

## F. Pending

- Blind playtest with a strong Android reverse engineer and a general CTF player.
- Production solve with a real rCTF team token against the deployed endpoint.
- Organizer approval of the static flag and author credit.
