-- Immutable market-input captures for competitive challenges.
-- Derived inputs (params, readings without raw values) are permanent; provider-sourced raw values
-- are stored separately and may only ever be cleared (retention policy), never altered.
CREATE TABLE market_captures (
  id             uuid PRIMARY KEY,
  created_at     timestamptz NOT NULL DEFAULT now(),
  mode           text NOT NULL CHECK (mode IN ('live', 'historical', 'sandbox')),
  mode_options   jsonb NOT NULL,
  spec           jsonb NOT NULL CHECK (jsonb_typeof(spec) = 'object'),
  params         jsonb NOT NULL CHECK (jsonb_typeof(params) = 'object'),
  readings       jsonb NOT NULL CHECK (jsonb_typeof(readings) = 'array'),
  raw            jsonb,
  raw_expires_at timestamptz,
  input_hash     text NOT NULL CHECK (char_length(input_hash) = 64)
);
CREATE INDEX market_captures_created_at_idx ON market_captures (created_at DESC);
CREATE INDEX market_captures_raw_expiry_idx ON market_captures (raw_expires_at) WHERE raw IS NOT NULL;

CREATE FUNCTION market_captures_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.mode IS DISTINCT FROM OLD.mode
     OR NEW.mode_options IS DISTINCT FROM OLD.mode_options OR NEW.spec IS DISTINCT FROM OLD.spec OR NEW.params IS DISTINCT FROM OLD.params
     OR NEW.readings IS DISTINCT FROM OLD.readings OR NEW.input_hash IS DISTINCT FROM OLD.input_hash
     OR NEW.raw_expires_at IS DISTINCT FROM OLD.raw_expires_at
     OR (NEW.raw IS DISTINCT FROM OLD.raw AND NEW.raw IS NOT NULL) THEN
    RAISE EXCEPTION 'market captures are immutable; only expired raw values may be cleared' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER market_captures_immutable_trg BEFORE UPDATE ON market_captures FOR EACH ROW EXECUTE FUNCTION market_captures_immutable();
