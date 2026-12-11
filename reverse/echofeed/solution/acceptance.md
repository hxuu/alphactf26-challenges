# EchoFeed - Acceptance Report (private, normal login + session bypass)

Artifact: `dist/echofeed.apk`
SHA-256: `fe3aa37543667ee32a501a13c3afeca6f23028cfb80ade6d1f1e70c2aa149400`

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
| Normal sign-in page | PASS | username/password + Create account screenshot |
| Normal registration/login API | PASS | curl register and password login |
| Feed, search, profile, follow, messages | PASS | release APK / API |
| Flag visible after Alice bypass | PASS | local solve and Messages endpoint |
| Flag absent from APK | PASS | `verify_release.py` |

## B. Session-code bypass

| Check | Result | Evidence |
|---|---|---|
| Bridge discoverable in JADX | PASS | `SessionCodeBridge.deriveSessionCode` |
| Contract hints discoverable | PASS | `SessionCodeContract` (SHA-256, username, hex) |
| `session_code` login field present | PASS | `LoginRequest` DTO / DEX string |
| Native secret present | PASS | `echofeed-session-secret-2026` in both ABIs |
| JNI symbol present | PASS | `Java_com_echofeed_session_SessionCodeBridge_deriveSessionCode` |
| Alice code vector | PASS | Go, Rust and Android tests match `2cd1f0...` |
| Wrong session code rejected | PASS | 401 `invalid_credentials` |
| Normal password login still works | PASS | registration and login curl |

## C. Team isolation

| Check | Result | Evidence |
|---|---|---|
| Separate team databases | PASS | lazy `ef4_<hash>` databases per team token |
| Different NPC data per team | PASS | team-01 and team-02 are separate databases |
| Missing/invalid team context fails closed | PASS | 401 before DB access |
| Session code shared across teams | PASS | logs in as `alice` in the requesting team's DB |

## D. Ordinary API

| Check | Result | Evidence |
|---|---|---|
| Registration requires username/email/password | PASS | 201 with a token |
| Login accepts password | PASS | normal user login |
| Login accepts session_code bypass | PASS | Alice login |
| Message reads/sends require participant | PASS | nonparticipant forbidden; empty conversation list |
| No SQL injection surface | PASS | login/search use placeholders |
| No SQL/stack/internal diagnostics | PASS | generic error shapes |

## E. Flag

| Check | Result | Evidence |
|---|---|---|
| Alice/Marcus conversation contains flag | PASS | seed and local solve |
| Non-Alice account cannot read it | PASS | separate account conversation list empty |
| Alice bypass reveals DM | PASS | local solve and Messages endpoint |
| Flag absent from APK | PASS | `verify_release.py` |

## F. Pending

- Blind playtest with a strong Android reverse engineer and a general CTF player.
- Production solve with a real rCTF team token against the deployed endpoint.
- Organizer approval of the static flag and author credit.
