# EchoFeed - Organizer Solution

**Flag:** `Alphactf{good_job_Android_go_brrrrr}`

> Organizer-only. Do not distribute this walkthrough to players.

## Normal user interaction

The visible app is a normal social app:

1. Install the APK.
2. Enter the API base URL (production default:
   `https://reverse-echofeed.challs.alphabit.club:9092`).
3. Paste the rCTF team token.
4. Register with username, email and password, or log in with username/password.
5. Use Feed, Search, Profiles, Follow, Messages and Settings.

There is no session-code field on the sign-in page. Normal users register and
log in with a password.

For local testing:

```text
API base URL: http://10.0.2.2:18080
Team token:   dev-token-team-01
Username:     normie
Password:     password123
```

The seeded `alice` account has a random password. The player does not need it:
the login URL also accepts a native-derived session code.

## The hidden bypass

`POST /api/v1/auth/login` accepts either:

```json
{"username":"alice","password":"..."}
```

or:

```json
{"username":"alice","session_code":"..."}
```

The Android `LoginRequest` DTO contains the optional `session_code` field, and
the native library contains the derivation code. The normal UI never asks for a
session code.

### Native session code

JADX:

```bash
jadx -d echofeed-jadx echofeed.apk
grep -R "SessionCode" echofeed-jadx/sources
```

Find:

```text
com.echofeed.session.SessionCodeBridge
    external fun deriveSessionCode(username: String): String

com.echofeed.session.SessionCodeContract
    FUNCTION = "deriveSessionCode"
    HASH     = "SHA-256"
    INPUT    = "username"
    FORMAT   = "lowercase hex"
```

The native library contains:

```text
lib/arm64-v8a/libechofeed_legacy.so
lib/x86_64/libechofeed_legacy.so
```

JNI symbol:

```text
Java_com_echofeed_session_SessionCodeBridge_deriveSessionCode
```

`strings` or Ghidra reveals the hardcoded secret:

```text
echofeed-session-secret-2026
```

The algorithm is:

```text
session_code = lowercase_hex(SHA-256(secret + ":" + lowercase_username))
```

Alice's code:

```text
SHA-256("echofeed-session-secret-2026:alice")
= 2cd1f0c2e888aa4a98d72be19122a04f91e873c46a0856f5ab06f2370c783d07
```

Compute it with `sha256sum`, CyberChef, Python or Frida.

## Bypass login as Alice

```bash
BASE="https://reverse-echofeed.challs.alphabit.club:9092"
TEAM="<rctf-team-token>"
CODE="2cd1f0c2e888aa4a98d72be19122a04f91e873c46a0856f5ab06f2370c783d07"

curl -s -X POST "$BASE/api/v1/auth/login" \
  -H "X-RCTF-Token: $TEAM" \
  -H "Content-Type: application/json" \
  -d "{\"username\":\"alice\",\"session_code\":\"$CODE\"}"
```

A wrong session code or wrong password returns `401 invalid_credentials`.

## Read the DM

```bash
curl -s "$BASE/api/v1/messages/conversations" \
  -H "X-RCTF-Token: $TEAM" \
  -H "Authorization: Bearer <alice-access-token>"
```

Open the conversation with `marcus_sec`, then:

```bash
curl -s "$BASE/api/v1/messages/conversations/<conversation-id>" \
  -H "X-RCTF-Token: $TEAM" \
  -H "Authorization: Bearer <alice-access-token>"
```

The flag is the last message:

```text
Alphactf{good_job_Android_go_brrrrr}
```

In the app, a player who obtains Alice's password could log in normally. The
intended route is the session-code login because Alice's password is random.

## Local full-chain test

```bash
cd reverse/echofeed/solution
cp local.env.example local.env
docker compose --env-file local.env up --build -d

# normal registration/login
curl -s -X POST http://127.0.0.1:18080/api/v1/auth/register \
  -H 'X-RCTF-Token: dev-token-team-01' \
  -H 'Content-Type: application/json' \
  -d '{"username":"normie","email":"normie@example.com","password":"password123"}'

# Alice bypass
set -a; . local.env; set +a
python3 -m venv .venv
.venv/bin/pip install requests
.venv/bin/python solve.py \
  --base-url http://127.0.0.1:18080 \
  --team-token dev-token-team-01 \
  --session-secret "$SESSION_SECRET" \
  --expected-flag "$FLAG"
```

Expected:

```text
[*] username: alice
[*] session code: 2cd1f0c2e888aa4a98d72be19122a04f91e873c46a0856f5ab06f2370c783d07
[+] logged in as alice
[+] flag: Alphactf{good_job_Android_go_brrrrr}
[*] full chain succeeded
```

## Notes

- The sign-in page is a normal username/password form with registration.
- The session-code bypass is hidden on the same login URL.
- The native library contains the session secret and SHA-256 derivation.
- There is no SQL injection, envelope, HKDF, HMAC or recovery flow.
- Each team has its own database, NPC data and flag conversation.
- The static flag is shared across teams by organizer request.
