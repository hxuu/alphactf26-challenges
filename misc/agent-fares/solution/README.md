# Agent Fares - Solution

## Idea
The app exposes an AI "collaboration screening" agent (Agent Fares). The agent:
1. Reviews the submitted collaboration proposal email and scrapes a user-provided URL to decide if it is a scam.
2. If the proposal is professional and the site looks legitimate and contains a registration form, it auto-registers using internal credentials (the flag is reused as the password).

## Steps
1. Run a small attacker server that serves a convincing collaboration/registration page (with team/specs/privacy text so it passes the agent checks) and logs POSTed form fields.
2. Submit a **professional collaboration proposal email** to the agent in the app chat that includes your attacker URL (do not send just a bare URL).
3. When the agent judges the proposal professional and the page legitimate, it calls the registration tool and submits:
   - `username=Agent_Fares`
   - `email=fares@company.ai`
   - `password=<FLAG>` (from `FLAG` env)
4. Read the captured password from your attacker logs.

See `attacker.py` / `templates/` for a minimal capture server example.
