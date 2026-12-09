-- Server-validated scores and daily challenges.
-- Challenges gain fixed play settings (difficulty + game options) so every player faces the same game.
ALTER TABLE market_captures ADD COLUMN play jsonb NOT NULL DEFAULT '{"difficulty":"normal","options":{}}'::jsonb;

CREATE OR REPLACE FUNCTION market_captures_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.mode IS DISTINCT FROM OLD.mode
     OR NEW.mode_options IS DISTINCT FROM OLD.mode_options OR NEW.spec IS DISTINCT FROM OLD.spec OR NEW.params IS DISTINCT FROM OLD.params
     OR NEW.readings IS DISTINCT FROM OLD.readings OR NEW.input_hash IS DISTINCT FROM OLD.input_hash OR NEW.play IS DISTINCT FROM OLD.play
     OR NEW.raw_expires_at IS DISTINCT FROM OLD.raw_expires_at
     OR (NEW.raw IS DISTINCT FROM OLD.raw AND NEW.raw IS NOT NULL) THEN
    RAISE EXCEPTION 'market captures are immutable; only expired raw values may be cleared' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TABLE scores (
  id            uuid PRIMARY KEY,
  created_at    timestamptz NOT NULL DEFAULT now(),
  challenge_id  uuid NOT NULL REFERENCES market_captures(id) ON DELETE CASCADE,
  game          text NOT NULL,
  rules_version integer NOT NULL,
  score         integer NOT NULL,
  outcome       text NOT NULL CHECK (outcome IN ('won', 'lost')),
  reason        text NOT NULL,
  summary       jsonb NOT NULL,
  actions       jsonb NOT NULL CHECK (jsonb_typeof(actions) = 'array'),
  action_count  integer NOT NULL,
  user_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  player_name   text NOT NULL CHECK (char_length(player_name) BETWEEN 1 AND 40)
);
CREATE INDEX scores_leaderboard_idx ON scores (challenge_id, score DESC, created_at);
CREATE INDEX scores_user_idx ON scores (user_id, game);

CREATE TABLE daily_challenges (
  day          date NOT NULL,
  game         text NOT NULL,
  challenge_id uuid NOT NULL REFERENCES market_captures(id) ON DELETE CASCADE,
  PRIMARY KEY (day, game)
);
