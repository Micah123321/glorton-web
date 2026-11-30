-- Form is frozen display metadata; preserve existing boards and score projections.
ALTER TABLE endurance_runs ADD COLUMN form TEXT NOT NULL DEFAULT 'classic';
