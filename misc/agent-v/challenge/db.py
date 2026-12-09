import os
import sqlite3
from werkzeug.security import check_password_hash, generate_password_hash

DB_PATH = os.getenv("DB_PATH", "/tmp/app.db")


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_db()
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            groq_api_key TEXT NOT NULL DEFAULT ''
        )
        """
    )
    conn.commit()
    conn.close()


def create_user(username: str, password: str):
    conn = get_db()
    try:
        conn.execute(
            "INSERT INTO users (username, password_hash) VALUES (?, ?)",
            (username, generate_password_hash(password)),
        )
        conn.commit()
        return True, None
    except sqlite3.IntegrityError:
        return False, "Username already exists."
    finally:
        conn.close()


def verify_user(username: str, password: str):
    conn = get_db()
    row = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()
    conn.close()
    if row and check_password_hash(row["password_hash"], password):
        return dict(row)
    return None


def get_user_by_id(user_id: int):
    conn = get_db()
    row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    conn.close()
    return dict(row) if row else None


def get_user_api_key(user_id: int) -> str:
    conn = get_db()
    row = conn.execute("SELECT groq_api_key FROM users WHERE id = ?", (user_id,)).fetchone()
    conn.close()
    return (row["groq_api_key"] or "").strip() if row else ""


def set_user_api_key(user_id: int, api_key: str):
    conn = get_db()
    conn.execute("UPDATE users SET groq_api_key = ? WHERE id = ?", (api_key.strip(), user_id))
    conn.commit()
    conn.close()
