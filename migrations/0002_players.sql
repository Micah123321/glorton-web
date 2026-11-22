CREATE TABLE IF NOT EXISTS endurance_players (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL
);
ALTER TABLE endurance_runs ADD COLUMN player_id TEXT;
ALTER TABLE endurance_runs ADD COLUMN board_key TEXT;
CREATE TABLE IF NOT EXISTS endurance_scores (
 player_id TEXT NOT NULL REFERENCES endurance_players(id),
 board_key TEXT NOT NULL,
 run_id TEXT NOT NULL REFERENCES endurance_runs(id),
 kills INTEGER NOT NULL,
 duration_ms INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 PRIMARY KEY(player_id, board_key)
);
CREATE INDEX IF NOT EXISTS endurance_personal_board ON endurance_scores(board_key, kills DESC, duration_ms ASC, created_at ASC, run_id ASC);
CREATE INDEX IF NOT EXISTS endurance_player_runs ON endurance_runs(player_id, completed_at);
