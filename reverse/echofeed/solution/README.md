# EchoFeed - Organizer Solution (session code)

**Flag:** `Alphactf{good_job_Android_go_brrrrr}`

> Organizer-only. Do not distribute this walkthrough to players.

## Normal user interaction

1. Install the APK.
2. Enter the API base URL (production default:
   `https://reverse-echofeed.challs.alphabit.club:9092`).
3. Paste the rCTF team token.
4. Enter a username and a session code.
5. Log in, then use Feed, Search, Messages and Settings.

For local testing:

```text
API base URL: http://10.0.2.2:18080   (emulator)
Team token:   dev-token-team-01
Username:     alice
Session code: 2cd1f0c2e888aa4a98d72be19122a04f91e873c46a0856f5ab06f2370c783d07
```

There is no registration, password, refresh token or recovery flow. The only
login route is:

```text
POST /api/v1/auth/session
{"username":"alice","session_code":"<code>"}
```

## Stage 1 - Reverse the session code

### JADX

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

### Native library

The APK contains:

```text
lib/arm64-v8a/libechofeed_legacy.so
lib/x86_64/libechofeed_legacy.so
```

The exported JNI symbol is:

```text
Java_com_echofeed_session_SessionCodeBridge_deriveSessionCode
```

`strings` or Ghidra reveals the hardcoded secret:

```text
echofeed-session-secret-2026
```

Ghidra shows the algorithm:

```text
session_code = lowercase_hex(SHA-256(secret + ":" + lowercase_username))
```

For this build the secret is `echofeed-session-secret-2026`, so Alice's code is:

```text
SHA-256("echofeed-session-secret-2026:alice")
= 2cd1f0c2e888aa4a98d72be19122a04f91e873c46a0856f5ab06f2370c783d07
```

The player can compute this with CyberChef, `sha256sum`, Python, or by calling
the native function with Frida.

## Stage 2 - Log in as Alice

```bash
BASE="https://reverse-echofeed.challs.alphabit.club:9092"
TEAM="<rctf-team-token>"
CODE="2cd1f0c2e888aa4a98d72be19122a04f91e873c46a0856f5ab06f2370c783d07"

curl -s -X POST "$BASE/api/v1/auth/session" \
  -H "X-RCTF-Token: $TEAM" \
  -H "Content-Type: application/json" \
  -d "{\"username\":\"alice\",\"session_code\":\"$CODE\"}"
```

Response:

```json
{
  "access_token": "<jwt>",
  "expires_in": 43200,
  "user": {"id":"...","username":"alice","bio":"...","avatar_url":null,"created_at":"..."}
}
```

A wrong code returns `401 invalid_session`; a missing team token returns
`401 unauthorized`.

## Stage 3 - Read the flag DM

```bash
curl -s "$BASE/api/v1/messages/conversations" \
  -H "X-RCTF-Token: $TEAM" \
  -H "Authorization: Bearer <access-token>"
```

Open the conversation with `marcus_sec`:

```bash
curl -s "$BASE/api/v1/messages/conversations/<conversation-id>" \
  -H "X-RCTF-Token: $TEAM" \
  -H "Authorization: Bearer <access-token>"
```

The flag is the last message:

```text
Alphactf{good_job_Android_go_brrrrr}
```

In the app: log in as `alice` with the code, open **Messages**, tap
`@marcus_sec`, and read the flag.

## Local full-chain test

```bash
cd reverse/echofeed/solution
cp local.env.example local.env
docker compose --env-file local.env up --build -d

set -a; . local.env; set +a
python3 -m venv .venv
.venv/bin/pip install requests

.venv/bin/python solve.py \
  --base-url http://127.0.0.1:18080 \
  --team-token dev-token-team-01 \
  --session-secret "$SESSION_SECRET" \
  --expected-flag "$FLAG"
```

Expected output:

```text
[*] username: alice
[*] session code: 2cd1f0c2e888aa4a98d72be19122a04f91e873c46a0856f5ab06f2370c783d07
[+] logged in as alice
[+] flag: Alphactf{good_job_Android_go_brrrrr}
[*] full chain succeeded
```

Local team tokens: `dev-token-team-01` through `dev-token-team-16`.

## Notes

- The challenge is now a native session-code reversing task plus a direct DM read.
- There is no SQL injection, envelope, HKDF, HMAC or account-recovery flow.
- Each team still has its own database, NPC data and flag conversation.
- The static flag is shared across teams by organizer request.
- The session secret is hardcoded in the native library and in the backend env.
