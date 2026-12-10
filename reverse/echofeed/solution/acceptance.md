# EchoFeed - Acceptance Report (private, simplified)

Artifact: `dist/echofeed.apk`
SHA-256: `04a6139e657fcb1618f7a56e9025c4fe69ce8c80b1ea0f0261498fae6c77143f`

Environment: x86_64 Android 16 emulator, Pixel 8 Pro (arm64 native-load check),
Go 1.27 local / 1.24 Docker, Rust 1.100, NDK 27.1, PostgreSQL 16, JDK 21,
Gradle 8.13.

## A. Build and client

| Check | Result | Evidence |
|---|---|---|
| Go backend builds and tests | PASS | `go test ./...` |
| Rust tests and vectors | PASS | `cargo test`; root-secret key and seed-hex proof |
| Both native ABIs packaged | PASS | `lib/arm64-v8a`, `lib/x86_64` |
| Release APK installs | PASS | installed on x86_64 emulator |
| Native library loads | PASS | logcat load on x86_64 and arm64 |
| JNI key/proof vectors | PASS | x86_64 instrumented test, 2/2 passed |
| Registration/login/refresh/logout | PASS | API and app login tested |
| Feed, posting, search, profile, follow | PASS | local solve and Android UI |
| Conversations and participant check | PASS | competitor sees no Alice/Marcus conversation |
| Dormant migration classes present | PASS | JADX / DEX strings |
| JNI bridge present | PASS | `deriveEnvelopeKey`, `makeRecoveryProof` in DEX and `.so` |
| Flag absent from APK | PASS | `verify_release.py` |
| No custom install ID or directory proof | PASS | source review |

## B. Ordinary API security

| Check | Result | Evidence |
|---|---|---|
| Login and search parameterized | PASS | SQL uses `$1` placeholders |
| Legacy directory parameterized | PASS | SQL-looking filter returns no rows |
| Message reads/sends require participant | PASS | nonparticipant forbidden; empty conversation list |
| No SQL/stack/internal diagnostics | PASS | generic error shapes |

## C. Team isolation

| Check | Result | Evidence |
|---|---|---|
| Separate team databases | PASS | lazy `ef2_<hash>` databases per team token |
| Different NPC data per team | PASS | team-01 and team-02 Alice UUIDs/envelopes differ |
| Wrong-team recovery fails | PASS | wrong UUID/seed proof returns 400 |
| Missing/invalid team context fails closed | PASS | 401 before DB access |

## D. Crypto and envelope

| Check | Result | Evidence |
|---|---|---|
| Envelope key is the root secret | PASS | Go and Rust tests |
| AES-256-GCM envelope vector | PASS | Go test and Python decrypt in solve |
| 57-byte plaintext, version `0x01` | PASS | solve parses 57 bytes |
| Decrypted UUID equals Alice's DB row | PASS | solve compares directory UUID |
| Decrypted seed equals server-side seed | PASS | seed-hex proof succeeds |
| Tampered envelope fails | PASS | Go test |
| Recovery proof is seed hex | PASS | Go/Rust/Python match |
| Wrong seed/proof fails | PASS | 400 `recovery_failed` |

## E. Legacy directory

| Check | Result | Evidence |
|---|---|---|
| Route and filter discoverable in APK | PASS | `LegacyMigrationApi`, `LegacyMigrationContract` |
| Team context required, no user token | PASS | endpoint only uses `X-RCTF-Token` |
| Response includes `envelope_b64` | PASS | local curl and solve |
| Response includes Alice UUID/display name | PASS | local curl |
| SQL-looking filter does not inject | PASS | `' OR '1'='1' -- ` returns empty |
| No legacy reader role remains | PASS | source review |

## F. Recovery flaw and flag

| Check | Result | Evidence |
|---|---|---|
| Recovery start creates pending request | PASS | `recovery_requests` insert |
| Fabricated request UUID accepted | PASS | local solve uses random UUID |
| Invalid proof fails | PASS | 400 `recovery_failed` |
| Successful reset revokes sessions | PASS | update statement |
| Alice login after reset | PASS | local solve |
| Flag only in Alice/Marcus DM | PASS | seed and local solve |
| Competitor cannot read before takeover | PASS | empty conversation list |

## G. Pending

- Blind playtest with a strong Android reverse engineer and a general CTF
  player.
- Production solve with a real rCTF team token against the deployed endpoint.
- Physical-device JNI vector test (arm64 library load was verified; the
  instrumented vector test was run on x86_64).
- Organizer approval of the static flag and author credit.
