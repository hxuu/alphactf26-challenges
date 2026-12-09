#!/usr/bin/env python3
"""Browser check for the local Cite 6 Resto stack.

Runs a real Chromium against the staff portal, follows the ticket redirect,
executes the reflected status-page script, and calls /bot/login. Use the
Playwright base image; this file is test-only and is not copied into an image.

    python3 mkticket.py  # or create the ticket with solve.py --local-flag
    docker run --rm --network host \
      -v "$PWD/browser_check.py:/browser_check.py:ro" --entrypoint python \
      mcr.microsoft.com/playwright/python:v1.52.0-noble \
      /browser_check.py http://127.0.0.1:8002 <sid> <ticket> 'Alphactf{local_test}'
"""

import sys

import requests
from playwright.sync_api import sync_playwright


def main():
    staff = sys.argv[1].rstrip("/")
    sid = sys.argv[2]
    ticket = sys.argv[3]
    flag = sys.argv[4]

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            args=["--no-sandbox", "--disable-dev-shm-usage"],
        )
        context = browser.new_context()
        page = context.new_page()
        page.goto(f"{staff}/tickets/{ticket}", wait_until="networkidle", timeout=15000)
        print("url:", page.url)
        print("cookies after xss:", [(c["name"], c["value"]) for c in context.cookies()])
        status = page.evaluate(
            """async (token) => {
                const response = await fetch('/bot/login', {
                    method: 'POST',
                    headers: {'content-type': 'application/json'},
                    body: JSON.stringify({token}),
                });
                return response.status;
            }""",
            flag,
        )
        print("bot login:", status)
        context.close()
        browser.close()

    r = requests.get(f"{staff}/vault", cookies={"sid": sid}, timeout=10)
    print("vault:", r.status_code, r.text[:80])


if __name__ == "__main__":
    main()
