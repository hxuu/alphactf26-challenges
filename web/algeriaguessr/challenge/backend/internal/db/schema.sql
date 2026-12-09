-- AlgeriaGuessr v2.0 — Frozen PostgreSQL 16+ Schema (Free-For-All Sessions + /contribute)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Singleton global configuration
CREATE TABLE game_config (
    id                  SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    anticheat_config    JSONB NOT NULL DEFAULT '{
        "same_network_enabled": false,
        "cluster_max_dist_km": 5.0,
        "cluster_min_err_km": 30.0,
        "fast_submit_s": 5,
        "fast_submit_max_km": 15.0
    }'::jsonb,
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO game_config (id) VALUES (1) ON CONFLICT DO NOTHING;

-- Teams
CREATE TABLE teams (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL,
    status              TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'DISQUALIFIED')),
    points              INTEGER NOT NULL DEFAULT 0 CHECK (points BETWEEN 0 AND 500),
    total_game_t2       INTEGER NOT NULL DEFAULT 0 CHECK (total_game_t2 >= 0),
    points_reached_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_teams_leaderboard
    ON teams (points DESC, total_game_t2 DESC, points_reached_at ASC, id ASC)
    WHERE status <> 'DISQUALIFIED';

-- Contributed & Verified Image Pool (/contribute -> Admin Workbench -> READY)
CREATE TABLE images (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    author              TEXT NOT NULL,
    place_name          TEXT NOT NULL,
    true_lat            DOUBLE PRECISION NOT NULL CHECK (true_lat BETWEEN 18.0 AND 38.5),
    true_lng            DOUBLE PRECISION NOT NULL CHECK (true_lng BETWEEN -9.5 AND 12.5),
    true_year           INTEGER NOT NULL CHECK (true_year BETWEEN 1830 AND 2026),
    wilaya              SMALLINT NOT NULL CHECK (wilaya BETWEEN 1 AND 58),
    region              TEXT NOT NULL CHECK (region IN (
                            'north', 'highlands', 'kabylie', 'constantine_area',
                            'oran_area', 'south', 'deep_sahara'
                        )),
    source_type         TEXT NOT NULL CHECK (source_type IN ('original_photo', 'family_archive', 'internet_hard')),
    source_url          TEXT NOT NULL DEFAULT '',
    evidence_notes      TEXT NOT NULL CHECK (char_length(evidence_notes) >= 15),
    difficulty          TEXT NOT NULL CHECK (difficulty IN ('easy', 'medium', 'hard')),
    rights_confirmed    BOOLEAN NOT NULL CHECK (rights_confirmed = TRUE),
    sha256              TEXT NOT NULL UNIQUE,
    perceptual_hash     TEXT NOT NULL,
    exif_lat            DOUBLE PRECISION,
    exif_lng            DOUBLE PRECISION,
    exif_year           INTEGER,
    auto_flags          JSONB NOT NULL DEFAULT '[]'::jsonb,
    status              TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK (status IN (
                            'PENDING_REVIEW', 'READY', 'REJECTED', 'RETIRED'
                        )),
    verified_by         TEXT,
    verified_at         TIMESTAMPTZ,
    reviewer_notes      TEXT NOT NULL DEFAULT '',
    raw_path            TEXT NOT NULL,
    served_path         TEXT,
    thumb_path          TEXT,
    mime_type           TEXT NOT NULL DEFAULT 'image/jpeg',
    width               INTEGER NOT NULL,
    height              INTEGER NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_images_status ON images (status);
CREATE INDEX idx_images_author ON images (author);
CREATE INDEX idx_images_phash ON images (perceptual_hash);

-- Free-For-All Sessions (e.g., Session 1, 2, 3)
CREATE TABLE sessions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title           TEXT NOT NULL,
    state           TEXT NOT NULL DEFAULT 'DRAFT' CHECK (state IN (
                        'DRAFT', 'LOBBY', 'COUNTDOWN', 'ROUND_ACTIVE',
                        'PAUSED', 'ROUND_REVEAL', 'SESSION_COMPLETE', 'VOIDED'
                    )),
    ctf_budget      INTEGER NOT NULL CHECK (ctf_budget BETWEEN 0 AND 500),
    current_round   SMALLINT NOT NULL DEFAULT 0,
    started_at      TIMESTAMPTZ,
    ended_at        TIMESTAMPTZ,
    void_reason     TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Invariant 1 DB-level guard: at most ONE session may be live at any time.
CREATE UNIQUE INDEX ux_sessions_single_live
    ON sessions ((1))
    WHERE state IN ('COUNTDOWN', 'ROUND_ACTIVE', 'ROUND_REVEAL', 'PAUSED');

-- Ordered rounds within a session
CREATE TABLE session_rounds (
    session_id      UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    round_num       SMALLINT NOT NULL CHECK (round_num >= 1),
    image_id        UUID NOT NULL REFERENCES images(id),
    duration_s      INTEGER NOT NULL CHECK (duration_s BETWEEN 30 AND 300),
    multiplier      DOUBLE PRECISION NOT NULL DEFAULT 1.0 CHECK (multiplier IN (1.0, 1.5, 2.0)),
    k_mult          SMALLINT NOT NULL DEFAULT 2 CHECK (k_mult IN (2, 3, 4)),
    voided          BOOLEAN NOT NULL DEFAULT FALSE,
    void_reason     TEXT,
    go_at           TIMESTAMPTZ,
    reveal_at       TIMESTAMPTZ,
    PRIMARY KEY (session_id, round_num)
);

-- Per-team submissions & scores for each round (Invariant 2: one submission per team per round)
CREATE TABLE round_submissions (
    session_id      UUID NOT NULL,
    round_num       SMALLINT NOT NULL,
    team_id         TEXT NOT NULL REFERENCES teams(id),
    submitted       BOOLEAN NOT NULL DEFAULT FALSE,
    auto_submitted  BOOLEAN NOT NULL DEFAULT FALSE,
    request_id      TEXT,
    lat             DOUBLE PRECISION,
    lng             DOUBLE PRECISION,
    year            INTEGER,
    distance_km     DOUBLE PRECISION,
    year_delta      INTEGER,
    loc_pts         INTEGER NOT NULL DEFAULT 0,
    year_pts        INTEGER NOT NULL DEFAULT 0,
    round_t2        INTEGER NOT NULL DEFAULT 0,
    submitted_at    TIMESTAMPTZ,
    PRIMARY KEY (session_id, round_num, team_id),
    FOREIGN KEY (session_id, round_num) REFERENCES session_rounds(session_id, round_num) ON DELETE CASCADE
);

-- Append-only CTF points ledger
CREATE TABLE points_ledger (
    id          BIGSERIAL PRIMARY KEY,
    team_id     TEXT NOT NULL REFERENCES teams(id),
    kind        TEXT NOT NULL CHECK (kind IN ('session_score', 'admin_adjust', 'admin_reset', 'void_reversal')),
    delta       INTEGER NOT NULL,
    before_pts  INTEGER NOT NULL CHECK (before_pts BETWEEN 0 AND 500),
    after_pts   INTEGER NOT NULL CHECK (after_pts BETWEEN 0 AND 500),
    session_id  UUID REFERENCES sessions(id),
    admin_id    TEXT,
    reason      TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (delta = after_pts - before_pts)
);

CREATE UNIQUE INDEX ux_ledger_session_settlement
    ON points_ledger (session_id, team_id)
    WHERE kind = 'session_score';

CREATE UNIQUE INDEX ux_ledger_session_void
    ON points_ledger (session_id, team_id)
    WHERE kind = 'void_reversal';

CREATE INDEX idx_ledger_team_recent ON points_ledger (team_id, id DESC);

-- Immutable event log (replay & audit)
CREATE TABLE events (
    id          BIGSERIAL PRIMARY KEY,
    session_id  UUID REFERENCES sessions(id),
    round_num   SMALLINT,
    team_id     TEXT REFERENCES teams(id),
    client_id   TEXT,
    seq         BIGINT NOT NULL DEFAULT 0,
    type        TEXT NOT NULL,
    payload     JSONB NOT NULL DEFAULT '{}'::jsonb,
    server_ts   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    client_ts   BIGINT,
    ip          INET,
    user_agent  TEXT
);

CREATE INDEX idx_events_session_seq ON events (session_id, seq ASC, id ASC) WHERE session_id IS NOT NULL;
CREATE INDEX idx_events_team_ts ON events (team_id, server_ts DESC) WHERE team_id IS NOT NULL;

-- Anti-cheat review queue flags (never auto-punish)
CREATE TABLE anti_cheat_flags (
    id              BIGSERIAL PRIMARY KEY,
    session_id      UUID REFERENCES sessions(id),
    round_num       SMALLINT,
    team_id         TEXT NOT NULL REFERENCES teams(id),
    flag_type       TEXT NOT NULL CHECK (flag_type IN (
                        'wrong_guess_cluster', 'suspiciously_fast',
                        'statistical_outlier', 'image_access_anomaly', 'same_network'
                    )),
    evidence        JSONB NOT NULL,
    status          TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'DISMISSED', 'ACTIONED')),
    resolved_by     TEXT,
    resolved_note   TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at     TIMESTAMPTZ
);

CREATE INDEX idx_flags_open ON anti_cheat_flags (created_at DESC) WHERE status = 'OPEN';

-- Admin audit log (append-only)
CREATE TABLE admin_audit_log (
    id          BIGSERIAL PRIMARY KEY,
    admin_id    TEXT NOT NULL,
    action      TEXT NOT NULL,
    target      TEXT NOT NULL,
    reason      TEXT NOT NULL,
    metadata    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Outbox for idempotent, retried rCTF2 scoreboard pushes
CREATE TABLE scoreboard_push_outbox (
    id              BIGSERIAL PRIMARY KEY,
    team_id         TEXT NOT NULL REFERENCES teams(id),
    target_points   INTEGER NOT NULL CHECK (target_points BETWEEN 0 AND 500),
    attempts        INTEGER NOT NULL DEFAULT 0,
    last_error      TEXT,
    next_retry_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    succeeded_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_scoreboard_outbox_pending
    ON scoreboard_push_outbox (next_retry_at ASC)
    WHERE succeeded_at IS NULL;
