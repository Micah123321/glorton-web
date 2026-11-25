-- This projection preserves raw runs and the legacy kills leaderboard.
-- Balance v3 uses its own season; existing raw runs remain untouched.
-- Keep integer rounding aligned with scoreBreakdown (global-v2).
DROP VIEW IF EXISTS endurance_global_candidates;
CREATE VIEW endurance_global_candidates AS
SELECT
 r.id, r.player_id, p.name, r.character, r.rules_version,
 r.opponents, r.stage, r.stocks, r.item_frequency, r.star_items,
 r.kills, r.duration_ms, r.completed_at,
 ((CASE r.opponents WHEN 1 THEN 100 WHEN 2 THEN 135 WHEN 3 THEN 165 END)
   * 15 * (200000 * r.kills + MAX(0, 20000 * r.kills - r.duration_ms))
   + MAX(12, 5 * r.stocks) * 100000) / (MAX(12, 5 * r.stocks) * 200000) AS score
FROM endurance_runs r
JOIN endurance_players p ON p.id = r.player_id
WHERE r.rules_version = 'endurance-v3'
 AND r.player_id IS NOT NULL AND r.player_id <> ''
 AND typeof(r.completed_at) = 'integer'
 AND typeof(r.started_at) = 'integer'
 AND r.started_at BETWEEN 0 AND 8640000000000000
 AND r.completed_at BETWEEN 0 AND 8640000000000000
 AND r.completed_at >= r.started_at
 AND r.completed_at - r.started_at <= 86400000
 AND typeof(r.kills) = 'integer' AND r.kills BETWEEN 1 AND 100000
 AND typeof(r.duration_ms) = 'integer' AND r.duration_ms BETWEEN 1 AND 43200000
 AND r.duration_ms <= r.completed_at - r.started_at + 5000
 AND r.kills <= r.duration_ms / 100 + 3
 AND typeof(r.opponents) = 'integer' AND r.opponents BETWEEN 1 AND 3
 AND typeof(r.stocks) = 'integer' AND r.stocks BETWEEN 1 AND 99
 AND r.stage IN ('rooftop', 'mogadishu', 'b52', 'space')
 AND r.character IN ('strawberry', 'peach', 'trash', 'coffee', 'default', 'aubergine')
 AND r.item_frequency = 3 AND r.star_items = 0;
