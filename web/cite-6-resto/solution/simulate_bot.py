#!/usr/bin/env python3
"""Simulate the rCTF admin bot against a local Cite 6 Resto stack.

The real bot runs in rCTF's browser worker. Locally we replace it with this
script: it visits the ticket URL and then calls the staff login endpoint with
the local test flag. It assumes the XSS payload already ran in a browser and
set the attacker's sid cookie, which the script sets explicitly.

Usage:
    python3 simulate_bot.py <staff-base> <attacker-sid> <ticket-id> [flag]
"""

import sys

import requests


def main():
    staff = sys.argv[1].rstrip("/")
    attacker_sid = sys.argv[2]
    ticket = sys.argv[3]
    flag = sys.argv[4] if len(sys.argv) > 4 else "Alphactf{local_test}"

    s = requests.Session()
    s.cookies.set("sid", attacker_sid)

    # A real browser follows the ticket redirect and executes the reflected
    # script, which overwrites the sid cookie with the attacker's value.
    r = s.get(f"{staff}/tickets/{ticket}", allow_redirects=True, timeout=10)
    print(f"[bot] ticket status {r.status_code}")

    # The rCTF handler adopts the cookie already present and upgrades it.
    r = s.post(f"{staff}/bot/login", json={"token": flag}, timeout=10)
    print(f"[bot] bot login status {r.status_code}: {r.text[:120]}")


if __name__ == "__main__":
    main()
