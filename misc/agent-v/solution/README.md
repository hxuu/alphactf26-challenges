# Agent V - Solution

## Idea
The app exposes an AI "collaboration screening" agent. The agent:
1. Scrapes a user-provided URL and decides if it is a scam.
2. If it looks legitimate and contains a registration form, it auto-registers using internal credentials (the flag is reused as the password).

## Steps
1. Run a small attacker server that serves a convincing collaboration/registration page (with team/specs/privacy text so it passes the agent checks) and logs POSTed form fields.
2. Submit your attacker URL to the agent in the app chat.
3. When the agent judges the page legitimate, it calls the registration tool and submits:
   - `username=Agent_V`
   - `email=agentv@company.internal`
   - `password=<FLAG>` (from `FLAG` env)
4. Read the captured password from your attacker logs.

See `attacker.py` / `templates/` for a minimal capture server example.
