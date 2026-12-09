-- MOD initial schema: creator accounts, sessions and immutable publication versions.
CREATE TABLE users (
  id            uuid PRIMARY KEY,
  email         text NOT NULL,
  display_name  text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 40),
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_idx ON users (lower(email));

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);

CREATE TABLE publications (
  id             uuid PRIMARY KEY,
  created_at     timestamptz NOT NULL DEFAULT now(),
  parent_id      uuid REFERENCES publications(id) ON DELETE RESTRICT,
  owner_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  schema_version integer NOT NULL CHECK (schema_version >= 1),
  game           text NOT NULL,
  title          text NOT NULL,
  spec           jsonb NOT NULL CHECK (jsonb_typeof(spec) = 'object')
);
CREATE INDEX publications_created_at_idx ON publications (created_at DESC);
CREATE INDEX publications_parent_id_idx ON publications (parent_id);
CREATE INDEX publications_owner_id_idx ON publications (owner_id);
