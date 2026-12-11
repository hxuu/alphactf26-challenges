#!/usr/bin/env python3

import os
import time
import threading
from functools import wraps
from flask import Flask, render_template, request, jsonify, session, redirect, url_for
from main import process_message
from db import init_db, create_user, verify_user, get_user_by_id, get_user_api_key, set_user_api_key

app = Flask(__name__)
app.secret_key = os.getenv("FLASK_SECRET_KEY", "dev-secret-change-me")

CHAT_RATE_LIMIT_SECONDS = 10
_chat_rate_lock = threading.Lock()
_last_chat_by_user = {}


def current_user():
    uid = session.get("user_id")
    if not uid:
        return None
    return get_user_by_id(uid)


def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if not current_user():
            if request.path.startswith("/api/") or request.path == "/chat":
                return jsonify({"error": "Authentication required. Please sign in."}), 401
            return redirect(url_for("login", next=request.path))
        return view(*args, **kwargs)
    return wrapped


@app.before_request
def ensure_db():
    init_db()


@app.context_processor
def inject_user():
    user = current_user()
    key = get_user_api_key(user["id"]) if user else ""
    return {
        "auth_user": user,
        "api_key_configured": bool(key),
    }


@app.route("/login", methods=["GET", "POST"])
def login():
    if current_user():
        return redirect(url_for("index"))
    error = None
    if request.method == "POST":
        username = (request.form.get("username") or "").strip()
        password = request.form.get("password") or ""
        user = verify_user(username, password)
        if user:
            session["user_id"] = user["id"]
            nxt = request.args.get("next") or url_for("index")
            return redirect(nxt)
        error = "Invalid username or password."
    return render_template("login.html", error=error, mode="login")


@app.route("/register", methods=["GET", "POST"])
def register():
    if current_user():
        return redirect(url_for("index"))
    error = None
    if request.method == "POST":
        username = (request.form.get("username") or "").strip()
        password = request.form.get("password") or ""
        confirm = request.form.get("confirm") or ""
        if len(username) < 3:
            error = "Username must be at least 3 characters."
        elif len(password) < 6:
            error = "Password must be at least 6 characters."
        elif password != confirm:
            error = "Passwords do not match."
        else:
            ok, err = create_user(username, password)
            if ok:
                user = verify_user(username, password)
                session["user_id"] = user["id"]
                return redirect(url_for("settings"))
            error = err
    return render_template("login.html", error=error, mode="register")


@app.route("/logout", methods=["POST"])
def logout():
    session.clear()
    return redirect(url_for("login"))


@app.route("/")
@login_required
def index():
    return render_template("index.html")


@app.route("/settings")
@login_required
def settings():
    return render_template("settings.html")


@app.route("/chat", methods=["POST"])
@login_required
def chat():
    data = request.get_json() or {}
    user_message = (data.get("message") or "").strip()

    if not user_message:
        return jsonify({"error": "Empty message"}), 400

    user = current_user()
    now = time.monotonic()
    with _chat_rate_lock:
        last = _last_chat_by_user.get(user["id"])
        if last is not None and (now - last) < CHAT_RATE_LIMIT_SECONDS:
            wait = max(1, int(CHAT_RATE_LIMIT_SECONDS - (now - last) + 0.999))
            return jsonify({"error": f"Rate limit: please wait {wait}s before sending another message."}), 429
        _last_chat_by_user[user["id"]] = now

    api_key = get_user_api_key(user["id"])
    if not api_key:
        return jsonify({"error": "Groq API key is not configured. Open Settings and add your key before starting."}), 400

    try:
        response = process_message(user_message, api_key=api_key)
        print(f"User: {user_message}\nAgent: {response}\n{'-'*50}")
        return jsonify({"response": response})
    except Exception as e:
        print(f"Error processing message: {e}")
        msg = str(e)
        if "GROQ_API_KEY is not set" in msg:
            msg = "Groq API key is not configured. Open Settings and add your key."
        return jsonify({"error": msg}), 500


@app.route("/api/settings", methods=["GET", "POST"])
@login_required
def api_settings():
    user = current_user()
    if request.method == "GET":
        key = get_user_api_key(user["id"])
        masked = ""
        if key:
            masked = ("*" * max(0, len(key) - 4)) + key[-4:]
        return jsonify({"configured": bool(key), "masked_key": masked})

    data = request.get_json() or {}
    key = (data.get("api_key") or "").strip()
    if not key:
        return jsonify({"error": "API key is required"}), 400
    set_user_api_key(user["id"], key)
    return jsonify({"ok": True, "configured": True, "masked_key": ("*" * max(0, len(key) - 4)) + key[-4:]})


if __name__ == "__main__":
    init_db()
    from waitress import serve
    serve(app, host="0.0.0.0", port=1337, threads=16)
