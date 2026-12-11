"""SQLite schema, connection helpers and seed data for Alpha-flix.

Note on the episode model: the spec's `content_path` column is deliberately NOT
created here. Nothing that the SQL injection can reach is allowed to hold a
usable path to the flag media, so the episode -> file mapping lives only in
server-side Python (`media.py`), outside the database entirely. See
"Intentional deviations" in README.md.
"""

import os
import sqlite3
import uuid
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
INSTANCE_DIR = Path(os.environ.get("ALPHAFLIX_INSTANCE_DIR") or BASE_DIR / "instance")
DB_PATH = INSTANCE_DIR / "alphaflix.db"

PLANS = ("free", "plus", "premium")
PLAN_RANK = {"free": 0, "plus": 1, "premium": 2}

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE,
    email         TEXT    NOT NULL UNIQUE,
    password_hash TEXT    NOT NULL,
    plan          TEXT    NOT NULL DEFAULT 'free'
                          CHECK (plan IN ('free', 'plus', 'premium')),
    created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS episodes (
    id         TEXT    PRIMARY KEY,
    number     INTEGER NOT NULL UNIQUE,
    title      TEXT    NOT NULL,
    synopsis   TEXT    NOT NULL DEFAULT '',
    runtime    INTEGER NOT NULL DEFAULT 45,
    visibility TEXT    NOT NULL DEFAULT 'locked'
                       CHECK (visibility IN ('locked', 'hidden')),
    min_plan   TEXT    NOT NULL DEFAULT 'premium'
                       CHECK (min_plan IN ('plus', 'premium'))
);
"""

# (number, title, synopsis, runtime, visibility, min_plan)
EPISODES = [
    (1, "Episode 1",
     "The crew settles in behind the masks and the first hour of the heist turns on a single missed detail.",
     47, "locked", "plus"),
    (2, "Episode 2",
     "An unplanned hostage forces the Professor to rewrite the timeline from a phone booth.",
     44, "locked", "premium"),
    (3, "Episode 3",
     "Loyalty is tested when the police get a name and the plan starts leaking.",
     50, "locked", "premium"),
    (4, "Episode 4",
     "Efficiency becomes a weapon as the workshop turns on itself.",
     46, "locked", "premium"),
    (5, "Episode 5",
     "A knock at the door changes everything for the negotiator on the inside.",
     42, "locked", "premium"),
    (6, "Episode 6",
     "The party starts early and the noise cancels the crew's best advantage.",
     49, "locked", "premium"),
    (7, "Episode 7",
     "Trust frays as one of their own starts making decisions alone.",
     43, "locked", "premium"),
    (8, "Episode 8",
     "The head of the snake finally reaches the table.",
     51, "hidden", "premium"),
    (9, "Episode 9",
     "Time runs out as the outside world catches up with the plan.",
     45, "locked", "premium"),
    (10, "Episode 10",
     "Everything converges on one street, one door and one last gamble.",
     55, "locked", "premium"),
]


def connect():
    """Open a connection with row access by name."""
    INSTANCE_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def create_schema(conn):
    conn.executescript(SCHEMA)
    conn.commit()


_REBUILD = {
    "users": (
        "id, username, email, password_hash, plan, created_at",
        "id, username, email, password_hash,"
        " CASE plan WHEN 'free_trial' THEN 'plus' ELSE plan END, created_at",
    ),
    "episodes": (
        "id, number, title, synopsis, runtime, visibility, min_plan",
        "id, number, title, synopsis, runtime, visibility,"
        " CASE min_plan WHEN 'free_trial' THEN 'plus' ELSE min_plan END",
    ),
}


def migrate_plan_names(conn):
    """Carry a database written by the Free Trial build over to `plus`.

    SQLite cannot change a CHECK constraint in place, so any table whose stored
    DDL still names `free_trial` is rebuilt from the current SCHEMA and its rows
    are copied across. Episode ids and account ids are preserved.
    """
    stored = {
        row["name"]: row["sql"] or ""
        for row in conn.execute("SELECT name, sql FROM sqlite_master WHERE type = 'table'")
    }
    stale = [name for name in ("users", "episodes") if "free_trial" in stored.get(name, "")]
    if not stale:
        return 0

    moved = 0
    for name in stale:
        target, source = _REBUILD[name]
        conn.executescript(f"ALTER TABLE {name} RENAME TO {name}_legacy;")
        create_schema(conn)  # recreates *name* with the current CHECK constraints
        moved += conn.execute(
            f"INSERT INTO {name} ({target}) SELECT {source} FROM {name}_legacy"
        ).rowcount
        conn.execute(f"DROP TABLE {name}_legacy")
        conn.commit()
    return moved


def seed_episodes(conn):
    existing = conn.execute("SELECT COUNT(*) AS n FROM episodes").fetchone()["n"]
    if existing:
        return 0
    rows = [
        (uuid.uuid4().hex, number, title, synopsis, runtime, visibility, min_plan)
        for number, title, synopsis, runtime, visibility, min_plan in EPISODES
    ]
    conn.executemany(
        "INSERT INTO episodes (id, number, title, synopsis, runtime, visibility, min_plan)"
        " VALUES (?, ?, ?, ?, ?, ?, ?)",
        rows,
    )
    conn.commit()
    return len(rows)


def ensure_database(force=False):
    """Create and seed the database on first run. Never destroys data by default."""
    if force and DB_PATH.exists():
        DB_PATH.unlink()
    conn = connect()
    try:
        create_schema(conn)
        migrate_plan_names(conn)
        return seed_episodes(conn)
    finally:
        conn.close()


if __name__ == "__main__":
    import sys

    seeded = ensure_database(force="--force" in sys.argv)
    print(f"database: {DB_PATH}")
    print(f"episodes seeded: {seeded}" if seeded else "episodes already present")
