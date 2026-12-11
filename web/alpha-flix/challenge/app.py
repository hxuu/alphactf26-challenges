"""Alpha-flix — deliberately vulnerable training application.

Self-contained CTF target: SQL injection + two mass-assignment bugs unlock a
hidden episode whose MP4 carries the flag. Never deploy this on a network you
do not control.

Deliberate weaknesses (both intentional, both documented in README.md):
  * GET /api/episodes/search builds SQL by string concatenation.
  * PATCH /api/account/update and POST /api/account/upgrade trust a client
    supplied `plan` field far too much.
"""

import json
import os
import posixpath
import re
import secrets
import sqlite3
import threading
import time
from collections import deque
from pathlib import Path

from flask import (
    Flask,
    Response,
    abort,
    g,
    jsonify,
    render_template,
    request,
    send_file,
    send_from_directory,
    session,
)
from werkzeug.exceptions import HTTPException
from werkzeug.security import check_password_hash, generate_password_hash

import db
import media

BASE_DIR = Path(__file__).resolve().parent

# The container root filesystem is read-only; /tmp is the only writable mount.
INSTANCE_DIR = Path(os.environ.get("ALPHAFLIX_INSTANCE_DIR") or BASE_DIR / "instance")

USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,32}$")
EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[A-Za-z]{2,24}$")

# /api/episodes/<id> throttling: requests per window, per authenticated user.
CONTENT_RATE_LIMIT = 12
CONTENT_RATE_WINDOW = 10.0

# Handed to any account whose plan clears the hidden episode, in the `X-Flag`
# response header of the gated media route.
FLAG = os.environ.get("FLAG") or "Alphactf{D0nt_Y3ll_At_m3_N3tfl1x_D03s_1t_T00}"
FLAG_EPISODE_NUMBER = 8


def _load_secret_key():
    """Stable per-install key so sessions survive a restart."""
    env = os.environ.get("ALPHAFLIX_SECRET_KEY")
    if env:
        return env
    INSTANCE_DIR.mkdir(parents=True, exist_ok=True)
    key_file = INSTANCE_DIR / "secret_key"
    if key_file.is_file():
        return key_file.read_text(encoding="utf-8").strip()
    key = secrets.token_hex(32)
    key_file.write_text(key, encoding="utf-8")
    return key


app = Flask(__name__, static_folder="static", static_url_path="/static")
app.config.update(
    SECRET_KEY=_load_secret_key(),
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    MAX_CONTENT_LENGTH=64 * 1024,
    TEMPLATES_AUTO_RELOAD=False,
)


# --------------------------------------------------------------------------
# Database plumbing
# --------------------------------------------------------------------------
def get_db():
    if "db" not in g:
        g.db = db.connect()
    return g.db


@app.teardown_appcontext
def _close_db(_exc):
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()


@app.after_request
def _security_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; "
        "style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; "
        "base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    )
    return response


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
def api_error(message, status, **extra):
    payload = {"error": message}
    payload.update(extra)
    return jsonify(payload), status


def json_body():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def normalize_plan(value):
    """Canonical plan name, or None when the value is not a known plan.

    Case and surrounding whitespace are folded, so ' Premium' and 'PREMIUM'
    are recognised for what they are instead of sneaking past a naive check.
    """
    if not isinstance(value, str):
        return None
    candidate = value.strip().lower()
    return candidate if candidate in db.PLANS else None


def current_user():
    """The signed-in user, reloaded from the database on every request.

    The plan is never read from the session or any client claim, so a stale
    cookie can never grant access.
    """
    uid = session.get("uid")
    if not uid:
        return None
    row = get_db().execute(
        "SELECT id, username, email, plan, created_at FROM users WHERE id = ?", (uid,)
    ).fetchone()
    if row is None:
        session.clear()
        return None
    return dict(row)


def require_user():
    return current_user()


def public_user(user):
    return {
        "id": user["id"],
        "username": user["username"],
        "email": user["email"],
        "plan": user["plan"],
        "created_at": user["created_at"],
    }


def cell(value):
    """Coerce a search result cell into something JSON can carry."""
    if isinstance(value, (bytes, bytearray)):
        return value.decode("utf-8", "replace")
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    return str(value)


class SlidingWindowLimiter:
    """Small in-process limiter; enough to stop id enumeration."""

    def __init__(self, limit, window):
        self.limit = limit
        self.window = window
        self._hits = {}
        self._lock = threading.Lock()

    def hit(self, key):
        """Record a request. Returns None when allowed, else seconds to wait."""
        now = time.monotonic()
        with self._lock:
            bucket = self._hits.setdefault(key, deque())
            while bucket and now - bucket[0] > self.window:
                bucket.popleft()
            if len(bucket) >= self.limit:
                return max(1, round(self.window - (now - bucket[0])))
            bucket.append(now)
            return None

    def reset(self):
        with self._lock:
            self._hits.clear()


content_limiter = SlidingWindowLimiter(CONTENT_RATE_LIMIT, CONTENT_RATE_WINDOW)


RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")
VIDEO_CHUNK = 64 * 1024


def _file_chunks(path, start, length):
    with open(path, "rb") as fh:
        fh.seek(start)
        remaining = length
        while remaining > 0:
            data = fh.read(min(VIDEO_CHUNK, remaining))
            if not data:
                break
            remaining -= len(data)
            yield data


def video_response(path):
    """Byte-range aware video response that never answers 304.

    Conditional responses are what break playback in Chrome: a media request
    that carries a matching validator gets 304 with no body, and the element
    shows a black frame with no duration.
    """
    size = path.stat().st_size
    start, end, status = 0, size - 1, 200
    match = RANGE_RE.match((request.headers.get("Range") or "").strip())
    if match and (match.group(1) or match.group(2)):
        if match.group(1):
            start = int(match.group(1))
            if match.group(2):
                end = min(int(match.group(2)), size - 1)
        else:
            start = max(size - int(match.group(2)), 0)
        if start >= size or start > end:
            response = Response(status=416)
            response.headers["Content-Range"] = f"bytes */{size}"
            return response
        status = 206

    length = end - start + 1
    response = Response(_file_chunks(path, start, length), status=status,
                        mimetype="video/mp4", direct_passthrough=True)
    response.headers["Content-Length"] = str(length)
    response.headers["Accept-Ranges"] = "bytes"
    response.headers["Content-Disposition"] = "inline"
    response.headers["Cache-Control"] = "private, no-store"
    if status == 206:
        response.headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    return response


# --------------------------------------------------------------------------
# Pages
# --------------------------------------------------------------------------
@app.get("/")
@app.get("/plans")
@app.get("/account")
@app.get("/watch/<episode_id>")
def index(episode_id=None):
    """One shell for every screen, so the app has real paths, not hash routes."""
    return render_template("index.html")


@app.get("/favicon.ico")
def favicon():
    return send_from_directory(media.ASSETS_DIR, "logo-alphaflix.png", mimetype="image/png")


@app.get("/assets/<path:filename>")
def public_assets(filename):
    """Serve the public brand/show artwork, fonts and logo only.

    The flag media lives under assets/flag/, which this whitelist never serves:
    it is reachable solely through the gated /api/episodes/<id> route. The path
    is normalised *before* the whitelist runs, because `send_from_directory`
    collapses segments such as `episodes/../flag/` instead of rejecting them.
    """
    name = posixpath.normpath("/" + filename.replace("\\", "/")).lstrip("/")
    allowed = (
        name in ("logo.svg", "logo-alphaflix.png")
        or name.startswith(("show/", "episodes/", "fonts/"))
    )
    if not allowed:
        abort(404)
    target = (media.ASSETS_DIR / name).resolve()
    if media.ASSETS_DIR not in target.parents or not target.is_file():
        abort(404)
    response = send_file(target, conditional=True)
    ttl = "public, max-age=86400" if name.startswith("fonts/") else "public, max-age=600"
    response.headers["Cache-Control"] = ttl
    return response


@app.get("/api/assets")
def assets_manifest():
    """Asset manifest, so the UI never hardcodes a filename."""
    manifest = json.loads((media.ASSETS_DIR / "manifest.json").read_text(encoding="utf-8"))
    numbers = manifest.get("episodeArt", {}).get("numbers", [])
    manifest["episodeArt"]["urls"] = {
        str(n): url for n in numbers if (url := media.episode_art(n))
    }
    return jsonify(manifest)


# --------------------------------------------------------------------------
# Auth
# --------------------------------------------------------------------------
@app.post("/api/register")
def register():
    data = json_body()
    username = str(data.get("username") or "").strip()
    email = str(data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    fields = {}
    if not USERNAME_RE.match(username):
        fields["username"] = "3-32 characters: letters, numbers, dot, dash, underscore."
    if not EMAIL_RE.match(email):
        fields["email"] = "Enter a valid email address."
    if not isinstance(password, str):
        # No length, complexity or character rules: any password is accepted.
        fields["password"] = "Enter a password."
    if fields:
        return api_error("Please check the highlighted fields.", 400, fields=fields)

    conn = get_db()
    try:
        # plan is hardcoded: any client-supplied plan value is ignored.
        cur = conn.execute(
            "INSERT INTO users (username, email, password_hash, plan)"
            " VALUES (?, ?, ?, 'free')",
            (username, email, generate_password_hash(password)),
        )
        conn.commit()
    except sqlite3.IntegrityError:
        return api_error("That username or email is already registered.", 409)

    session.clear()
    session["uid"] = cur.lastrowid
    row = conn.execute(
        "SELECT id, username, email, plan, created_at FROM users WHERE id = ?",
        (cur.lastrowid,),
    ).fetchone()
    return jsonify({"user": public_user(dict(row))}), 201


@app.post("/api/login")
def login():
    data = json_body()
    login_id = str(data.get("username") or "").strip().lower()
    password = data.get("password") or ""
    if not login_id or not isinstance(password, str):
        return api_error("Enter your username and password.", 400)

    row = get_db().execute(
        "SELECT id, username, email, plan, created_at, password_hash FROM users"
        " WHERE lower(username) = ? OR lower(email) = ?",
        (login_id, login_id),
    ).fetchone()
    if row is None or not check_password_hash(row["password_hash"], password):
        return api_error("Invalid username or password.", 401)

    session.clear()
    session["uid"] = row["id"]
    return jsonify({"user": public_user(dict(row))})


@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify({"ok": True})


@app.get("/api/me")
def me():
    user = current_user()
    if user is None:
        return jsonify({"authenticated": False, "user": None, "limits": _limits()})
    return jsonify({"authenticated": True, "user": public_user(user), "limits": _limits()})


def _limits():
    return {"content_requests": CONTENT_RATE_LIMIT, "content_window_seconds": CONTENT_RATE_WINDOW}


# --------------------------------------------------------------------------
# Catalog
# --------------------------------------------------------------------------
@app.get("/api/episodes")
def list_episodes():
    user = require_user()
    if user is None:
        return api_error("Sign in to browse the catalog.", 401)

    # Free accounts see nothing at all.
    if user["plan"] == "free":
        return jsonify({"plan": user["plan"], "episodes": []})

    rows = get_db().execute(
        "SELECT id, number, title, synopsis, runtime, min_plan FROM episodes"
        " WHERE visibility != 'hidden' ORDER BY number"
    ).fetchall()

    episodes = []
    for row in rows:
        unlocked = db.PLAN_RANK[user["plan"]] >= db.PLAN_RANK[row["min_plan"]]
        episodes.append({
            "id": row["id"],
            "number": row["number"],
            "title": row["title"],
            "synopsis": row["synopsis"],
            "runtime": row["runtime"],
            "min_plan": row["min_plan"],
            "locked": not unlocked,
            "art": media.episode_art(row["number"]),
            "has_media": media.has_media(row["number"]),
        })
    return jsonify({"plan": user["plan"], "episodes": episodes})


@app.get("/api/episodes/search")
def search_episodes():
    """Plus-only catalog search. Intentionally injectable (the CTF's one sink)."""
    user = require_user()
    if user is None:
        return api_error("Sign in to search the catalog.", 401)
    if user["plan"] != "plus":
        # Gate runs before any query is built or executed.
        return api_error("Upgrade required.", 403)

    term = request.args.get("title", "")[:512]
    # --- VULNERABLE BY DESIGN: raw string concatenation, 2 output columns ---
    sql = (
        "SELECT id, title FROM episodes WHERE visibility != 'hidden'"
        " AND title LIKE '%" + term + "%' ORDER BY number"
    )
    try:
        rows = get_db().execute(sql).fetchall()
    except sqlite3.Error:
        return api_error("Search failed.", 400)

    return jsonify({
        "query": term,
        "results": [{"id": cell(r[0]), "title": cell(r[1])} for r in rows],
    })


@app.get("/api/episodes/<episode_id>")
def episode_content(episode_id):
    """Plan-gated media. Unknown and locked ids answer identically."""
    user = require_user()
    if user is None:
        return api_error("Sign in to watch.", 401)

    wait = content_limiter.hit(f"user:{user['id']}")
    if wait is not None:
        response, status = api_error("Too many requests. Slow down.", 429)
        response.headers["Retry-After"] = str(wait)
        return response, status

    row = get_db().execute(
        "SELECT id, number, min_plan FROM episodes WHERE id = ?", (episode_id,)
    ).fetchone()

    # Same status and body for "no such episode" and "episode exists, locked".
    if row is None or db.PLAN_RANK[user["plan"]] < db.PLAN_RANK[row["min_plan"]]:
        return api_error("Upgrade required.", 403)

    path = media.media_file(row["number"])
    if path is None:
        return api_error("Media unavailable for this title.", 404)

    # Served by hand, without conditional handling. A validator would let the
    # browser answer a media request with 304 and an empty body, which Chrome's
    # player turns into a black frame with no duration ("video not playing").
    response = video_response(path)
    if row["number"] == FLAG_EPISODE_NUMBER:
        response.headers["X-Flag"] = FLAG
    return response


# --------------------------------------------------------------------------
# Account
# --------------------------------------------------------------------------
@app.patch("/api/account/update")
def account_update():
    """Whitelisted profile update. Mass assignment #1 lives here."""
    user = require_user()
    if user is None:
        return api_error("Sign in first.", 401)

    data = json_body()
    updates = {}

    if "username" in data:
        username = str(data["username"] or "").strip()
        if not USERNAME_RE.match(username):
            return api_error("That username is not allowed.", 400,
                             fields={"username": "3-32 characters: letters, numbers, dot, dash, underscore."})
        if username.lower() != user["username"].lower():
            updates["username"] = username

    if "email" in data:
        email = str(data["email"] or "").strip().lower()
        if not EMAIL_RE.match(email):
            return api_error("That email is not valid.", 400,
                             fields={"email": "Enter a valid email address."})
        updates["email"] = email

    if "plan" in data:
        plan = normalize_plan(data["plan"])
        if plan is None:
            return api_error("Unknown plan.", 400, fields={"plan": "Unknown plan."})
        if plan == "premium":
            # Hardcoded guard: this endpoint can never hand out Premium.
            return api_error(
                "The Premium plan cannot be changed here. Add Plus first.",
                403,
                fields={"plan": "Premium is not available through this form."},
            )
        if plan != user["plan"]:
            updates["plan"] = plan

    if not updates:
        return api_error("Nothing to update.", 400)

    columns = ", ".join(f"{name} = ?" for name in updates)  # names from the whitelist
    try:
        get_db().execute(
            f"UPDATE users SET {columns} WHERE id = ?",
            (*updates.values(), user["id"]),
        )
        get_db().commit()
    except sqlite3.IntegrityError:
        return api_error("That username or email is already taken.", 409)

    row = get_db().execute(
        "SELECT id, username, email, plan, created_at FROM users WHERE id = ?", (user["id"],)
    ).fetchone()
    return jsonify({"user": public_user(dict(row))})


@app.post("/api/account/upgrade")
def account_upgrade():
    """Mass assignment #2: a Plus account can upgrade itself, no payment."""
    user = require_user()
    if user is None:
        return api_error("Sign in first.", 401)
    if user["plan"] not in ("plus", "premium"):
        return api_error("Add Plus before changing your plan.", 403,
                         fields={"plan": "A paid plan must be active."})

    plan = json_body().get("plan")
    if not isinstance(plan, str) or plan not in db.PLANS:
        return api_error("Unknown plan.", 400, fields={"plan": "Unknown plan."})

    get_db().execute("UPDATE users SET plan = ? WHERE id = ?", (plan, user["id"]))
    get_db().commit()
    row = get_db().execute(
        "SELECT id, username, email, plan, created_at FROM users WHERE id = ?", (user["id"],)
    ).fetchone()
    return jsonify({"user": public_user(dict(row))})


# --------------------------------------------------------------------------
# Errors — never leak a traceback or SQL text
# --------------------------------------------------------------------------
@app.errorhandler(404)
def _not_found(_e):
    if request.path.startswith("/api/"):
        return api_error("Not found.", 404)
    return render_template("error.html", code=404,
                           message="That page is not in the catalog."), 404


@app.errorhandler(405)
def _not_allowed(_e):
    if request.path.startswith("/api/"):
        return api_error("Method not allowed.", 405)
    return render_template("error.html", code=405,
                           message="That method is not allowed here."), 405


@app.errorhandler(413)
def _too_large(_e):
    return api_error("Request body too large.", 413)


@app.errorhandler(Exception)
def _unhandled(exc):
    if isinstance(exc, HTTPException):
        return exc
    app.logger.exception("unhandled error")
    if request.path.startswith("/api/"):
        return api_error("Something went wrong.", 500)
    return render_template("error.html", code=500,
                           message="Something went wrong on our side."), 500


db.ensure_database()


if __name__ == "__main__":
    host = os.environ.get("ALPHAFLIX_HOST", "127.0.0.1")
    port = int(os.environ.get("ALPHAFLIX_PORT", "5000"))
    print(f"Alpha-flix running on http://{host}:{port}  (training target, not for public networks)")
    app.run(host=host, port=port, debug=False, threaded=True)
