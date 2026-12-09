-- Published versions are immutable records. Remixes create new rows with parent attribution.
-- Ownership may still be cleared by ON DELETE SET NULL when an account is removed.
CREATE FUNCTION publications_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
     OR NEW.schema_version IS DISTINCT FROM OLD.schema_version
     OR NEW.game IS DISTINCT FROM OLD.game
     OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.spec IS DISTINCT FROM OLD.spec THEN
    RAISE EXCEPTION 'publications are immutable; publish a new version instead' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER publications_immutable_trg
  BEFORE UPDATE ON publications
  FOR EACH ROW EXECUTE FUNCTION publications_immutable();
