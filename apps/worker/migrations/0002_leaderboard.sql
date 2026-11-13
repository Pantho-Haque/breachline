-- Leaderboard: read by rating, ties broken by most recent activity.
CREATE INDEX players_by_rating ON players(rating DESC, last_seen_at DESC);
