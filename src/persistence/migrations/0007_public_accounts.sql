ALTER TABLE users ADD COLUMN recovery_hash text;
ALTER TABLE drafts ADD COLUMN project jsonb NOT NULL DEFAULT '{}'::jsonb;
