-- Players, matches and the daily cost counter. D1 enforces foreign keys by default.

CREATE TABLE players (
  id            TEXT PRIMARY KEY,               -- 'p_' + random; also inside the session token
  name          TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 16),
  email         TEXT UNIQUE COLLATE NOCASE,     -- optional link (M6); guests have none
  rating        REAL NOT NULL DEFAULT 1500,     -- Glicko-2 rating (M6)
  rating_dev    REAL NOT NULL DEFAULT 350,
  created_at    INTEGER NOT NULL,
  last_seen_at  INTEGER NOT NULL
);

CREATE TABLE matches (
  id          TEXT PRIMARY KEY,                 -- also the MatchRoom Durable Object name for online matches
  mode        TEXT NOT NULL CHECK (mode IN ('offline', 'online')),
  map         TEXT NOT NULL,
  score_a     INTEGER NOT NULL,
  score_b     INTEGER NOT NULL,
  winner      TEXT NOT NULL CHECK (winner IN ('0', '1', 'draw')),
  seconds     INTEGER NOT NULL CHECK (seconds BETWEEN 0 AND 960),
  created_at  INTEGER NOT NULL
);
CREATE INDEX matches_by_time ON matches(created_at);

CREATE TABLE match_players (
  match_id   TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_id  TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  team       INTEGER NOT NULL CHECK (team IN (0, 1)),
  hero       TEXT NOT NULL,
  kills      INTEGER NOT NULL DEFAULT 0,
  deaths     INTEGER NOT NULL DEFAULT 0,
  assists    INTEGER NOT NULL DEFAULT 0,
  headshots  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (match_id, player_id)
) WITHOUT ROWID;
CREATE INDEX match_players_by_player ON match_players(player_id);

-- One row per UTC day: how many online matches started (the MAX_MATCHES_PER_DAY guard).
CREATE TABLE daily_usage (
  day      TEXT PRIMARY KEY,                    -- 'YYYY-MM-DD'
  matches  INTEGER NOT NULL DEFAULT 0
);
