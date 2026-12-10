# EchoFeed - Acceptance Report (private)

Artifact: `dist/echofeed.apk`
SHA-256: `045057ef6c9dca05ae5354841970734335a23427a96b637e27b47c044ff96602`

Environment: x86_64 Android 16 emulator, Pixel 8 Pro (Android 17, arm64)
native-load check, Go 1.27 local / 1.24 Docker, Rust 1.100, NDK 27.1,
PostgreSQL 16, JDK 21, Gradle 8.13.

## A. Build and client

| Check | Result | Evidence |
|---|---|---|
| Go backend builds and tests | PASS | `go test ./...` |
| Rust tests and cross-language vectors | PASS | `cargo test`; K_env and proof vectors match Go |
| Both native ABIs packaged | PASS | `lib/arm64-v8a` and `lib/x86_64` in APK |
| Release APK installs | PASS | installed on x86_64 emulator |
| Native library loads | PASS | logcat `Load ... libechofeed_legacy.so ... ok` on x86_64 and arm64 |
| JNI key/proof vectors | PASS | x86_64 instrumented test, 2/2 passed |
| Registration/login/refresh/logout | PASS | API and app login tested |
| Feed, posting, search, profile, follow | PASS | local solve and Android UI |
| Conversations and participant check | PASS | competitor sees no Alice/Marcus conversation |
| Dormant migration classes present | PASS | JADX / DEX strings |
| JNI bridge present | PASS | `deriveEnvelopeKey`, `makeRecoveryProof` in DEX and `.so` |
| Flag absent from APK | PASS | `verify_release.py` |
| No custom install ID or directory proof | PASS | client/backend source review |

## B. Ordinary API security

| Check | Result | Evidence |
|---|---|---|
| Login and search parameterized | PASS | SQL uses `$1` placeholders |
| Message reads/sends require participant | PASS | nonparticipant returns `forbidden`; empty conversation list |
| No SQL/stack/internal diagnostics | PASS | generic error shapes; legacy errors return empty items |
| Account IDs cannot mutate other accounts | PASS | handlers use the authenticated subject |

## C. Team isolation

| Check | Result | Evidence |
|---|---|---|
| Separate team databases | PASS | lazy `ef_<hash>` databases per team token |
| Different NPC data per team | PASS | team-01 and team-02 Alice UUIDs differ |
| Legacy SQLi cannot read `users`/`team_flag` | PASS | `UNION` and subquery probes return empty |
| Legacy reader has SELECT only on migration table | PASS | per-team role grants |
| Missing/invalid team context fails closed | PASS | 401 before DB access |
| Recovery in one team cannot mutate another | PASS | wrong-team UUID/proof fails |

## D. Crypto and envelope

| Check | Result | Evidence |
|---|---|---|
| HKDF-SHA256 K_env vector | PASS | Go and Rust tests |
| AES-256-GCM envelope vector | PASS | Go test and Python decrypt in solve |
| 57-byte plaintext, version `0x01` | PASS | solve parses 57 bytes |
| Decrypted UUID equals Alice's DB row | PASS | solve compares directory UUID |
| Decrypted seed equals server-side seed | PASS | proof computed from decrypted seed succeeds |
| Tampered envelope fails | PASS | Go test |
| Recovery proof current/previous day | PASS | Go test vectors |
| Wrong seed/UUID/date fails | PASS | negative recovery tests |

## E. Legacy directory

| Check | Result | Evidence |
|---|---|---|
| Route and filter discoverable in APK | PASS | `LegacyMigrationApi`, `LegacyMigrationContract` |
| Team context required, no user token | PASS | legacy endpoint only uses `X-RCTF-Token` |
| Normal response omits `envelope_b64` | PASS | local curl |
| True/false oracle stable | PASS | `1=1` returns Alice, `1=2` empty |
| Reference extraction recovers envelope | PASS | `solve.py` extracts 119 characters |
| SQL errors expose no diagnostics | PASS | malformed predicate returns `{"items":[]}` |
| Legacy role cannot read other tables | PASS | `users`/`team_flag` probes empty |

## F. Recovery flaw and flag

| Check | Result | Evidence |
|---|---|---|
| Recovery start creates pending request | PASS | `recovery_requests` insert |
| Fabricated request UUID accepted | PASS | local solve uses random UUID |
| Invalid proof fails | PASS | 400 `recovery_failed` |
| Proof for another account fails | PASS | wrong UUID/seed test |
| Successful reset revokes sessions | PASS | update statement |
| Alice login after reset | PASS | local solve |
| Flag only in Alice/Marcus DM | PASS | seed and local solve |
| Competitor cannot read before takeover | PASS | empty conversation list |

## G. Pending

- Blind playtest with a strong Android reverse engineer and a general CTF
  player; target 3-5 hours.
- Production solve with a real rCTF team token against the deployed endpoint.
- Physical-device JNI vector test (arm64 library load was verified; the
  instrumented vector test was run on x86_64).
- Ghidra blind-analysis check by an organizer who has not read the source.
- Organizer approval of the static flag and author credit.
