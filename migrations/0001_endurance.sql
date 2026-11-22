CREATE TABLE IF NOT EXISTS endurance_runs (
 id TEXT PRIMARY KEY,
 token_hash TEXT NOT NULL UNIQUE,
 client_hash TEXT NOT NULL,
 rules_version TEXT NOT NULL,
 opponents INTEGER NOT NULL CHECK(opponents BETWEEN 1 AND 3),
 stage TEXT NOT NULL CHECK(stage IN ('rooftop','mogadishu','b52','space')),
 stocks INTEGER NOT NULL CHECK(stocks BETWEEN 1 AND 99),
 item_frequency INTEGER NOT NULL CHECK(item_frequency BETWEEN 0 AND 5),
 star_items INTEGER NOT NULL CHECK(star_items IN (0,1)),
 character TEXT NOT NULL CHECK(character IN ('strawberry','peach','trash','coffee','default','aubergine')),
 started_at INTEGER NOT NULL,
 completed_at INTEGER,
 name TEXT,
 kills INTEGER CHECK(kills >= 0),
 duration_ms INTEGER CHECK(duration_ms >= 0)
);
CREATE INDEX IF NOT EXISTS endurance_board ON endurance_runs(
 rules_version, opponents, stage, stocks, item_frequency, star_items,
 kills DESC, duration_ms ASC, completed_at ASC, id ASC
) WHERE completed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS endurance_client_start ON endurance_runs(client_hash, started_at);
CREATE INDEX IF NOT EXISTS endurance_pending ON endurance_runs(started_at) WHERE completed_at IS NULL;
