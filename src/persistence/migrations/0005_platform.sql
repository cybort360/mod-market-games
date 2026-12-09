-- MOD distribution platform: identities, roles, games with stable URLs, versions, drafts,
-- play sessions (real analytics), community (ratings, comments, favourites, follows, collections),
-- moderation (reports, audit log) and a payments-disabled/test-mode marketplace ledger.

ALTER TABLE users ADD COLUMN role text NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'moderator', 'admin'));
ALTER TABLE users ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended'));
ALTER TABLE users ADD COLUMN handle text;
ALTER TABLE users ADD COLUMN bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 280);
CREATE UNIQUE INDEX users_handle_idx ON users (lower(handle));

CREATE TABLE games (
  id              uuid PRIMARY KEY,
  slug            text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{2,79}$'),
  owner_id        uuid REFERENCES users(id) ON DELETE SET NULL,
  title           text NOT NULL,
  archetype       text NOT NULL,
  category        text NOT NULL,
  tags            text[] NOT NULL DEFAULT '{}',
  visibility      text NOT NULL CHECK (visibility IN ('private', 'unlisted', 'public', 'removed')),
  moderation      text NOT NULL DEFAULT 'ok' CHECK (moderation IN ('ok', 'hidden')),
  featured        boolean NOT NULL DEFAULT false,
  editor_pick     boolean NOT NULL DEFAULT false,
  preview_token   text NOT NULL,
  current_version uuid REFERENCES publications(id),
  remix_of_game   uuid REFERENCES games(id) ON DELETE SET NULL,
  price_cents     integer NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  published_at    timestamptz
);
CREATE INDEX games_public_idx ON games (visibility, moderation, published_at DESC);
CREATE INDEX games_owner_idx ON games (owner_id);
CREATE INDEX games_search_idx ON games USING gin (to_tsvector('simple', title));
CREATE INDEX games_tags_idx ON games USING gin (tags);

-- Versions: publications are immutable; game_id/notes are attached at creation.
ALTER TABLE publications ADD COLUMN game_id uuid REFERENCES games(id) ON DELETE CASCADE;
ALTER TABLE publications ADD COLUMN notes text NOT NULL DEFAULT '';
CREATE INDEX publications_game_idx ON publications (game_id, created_at DESC);

CREATE TABLE drafts (
  id         text NOT NULL,
  owner_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      text NOT NULL,
  spec       jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id)
);

CREATE TABLE plays (
  id          uuid PRIMARY KEY,
  game_id     uuid NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  version_id  uuid NOT NULL REFERENCES publications(id) ON DELETE CASCADE,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  guest_id    text,
  started_at  timestamptz NOT NULL DEFAULT now(),
  ended_at    timestamptz,
  outcome     text CHECK (outcome IN ('won', 'lost')),
  score       integer,
  duration_ms integer CHECK (duration_ms >= 0),
  CHECK (user_id IS NOT NULL OR guest_id IS NOT NULL OR ended_at IS NOT NULL)
);
CREATE INDEX plays_game_idx ON plays (game_id, started_at DESC);
CREATE INDEX plays_user_idx ON plays (user_id, started_at DESC);

CREATE TABLE ratings (user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, game_id uuid NOT NULL REFERENCES games(id) ON DELETE CASCADE, stars smallint NOT NULL CHECK (stars BETWEEN 1 AND 5), updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, game_id));
CREATE TABLE comments (id uuid PRIMARY KEY, game_id uuid NOT NULL REFERENCES games(id) ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000), hidden boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX comments_game_idx ON comments (game_id, created_at DESC);
CREATE TABLE favourites (user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, game_id uuid NOT NULL REFERENCES games(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, game_id));
CREATE TABLE follows (follower_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, creator_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (follower_id, creator_id), CHECK (follower_id <> creator_id));
CREATE TABLE collections (id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80), public boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE collection_items (collection_id uuid NOT NULL REFERENCES collections(id) ON DELETE CASCADE, game_id uuid NOT NULL REFERENCES games(id) ON DELETE CASCADE, added_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (collection_id, game_id));

CREATE TABLE reports (
  id          uuid PRIMARY KEY,
  reporter_id uuid REFERENCES users(id) ON DELETE SET NULL,
  target_type text NOT NULL CHECK (target_type IN ('game', 'comment', 'user')),
  target_id   uuid NOT NULL,
  reason      text NOT NULL CHECK (reason IN ('spam', 'abuse', 'inappropriate', 'copyright', 'cheating', 'other')),
  details     text NOT NULL DEFAULT '' CHECK (char_length(details) <= 1000),
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  resolved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  resolution  text NOT NULL DEFAULT ''
);
CREATE INDEX reports_open_idx ON reports (status, created_at);
CREATE TABLE audit_log (id bigserial PRIMARY KEY, actor_id uuid REFERENCES users(id) ON DELETE SET NULL, action text NOT NULL, target_type text NOT NULL, target_id text NOT NULL, details jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());

-- Marketplace. Payments are disabled by default; in test mode, orders are simulated ledger
-- entries with no money movement (mode = 'test'), recorded with the revenue split.
CREATE TABLE products (
  id          uuid PRIMARY KEY,
  creator_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('paid_game', 'premium_template', 'cosmetic')),
  title       text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  price_cents integer NOT NULL CHECK (price_cents BETWEEN 50 AND 100000),
  game_id     uuid REFERENCES games(id) ON DELETE CASCADE,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE orders (
  id             uuid PRIMARY KEY,
  buyer_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  creator_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  product_id     uuid REFERENCES products(id) ON DELETE SET NULL,
  kind           text NOT NULL CHECK (kind IN ('paid_game', 'premium_template', 'cosmetic', 'tip')),
  amount_cents   integer NOT NULL CHECK (amount_cents > 0),
  creator_cents  integer NOT NULL,
  platform_cents integer NOT NULL,
  mode           text NOT NULL CHECK (mode = 'test'),
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (creator_cents + platform_cents = amount_cents)
);
CREATE INDEX orders_creator_idx ON orders (creator_id, created_at DESC);
CREATE TABLE entitlements (user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE, order_id uuid REFERENCES orders(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, product_id));
