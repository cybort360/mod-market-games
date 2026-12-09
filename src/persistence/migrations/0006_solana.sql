-- Optional Solana integration: wallet identity (challenge-based), verified chain links,
-- publication provenance, achievement attestations and devnet payment intents.
-- No private keys or seed phrases are ever stored. Market data never goes on-chain.

CREATE TABLE wallet_challenges (
  nonce      text PRIMARY KEY CHECK (nonce ~ '^[A-Za-z0-9]{16,64}$'),
  purpose    text NOT NULL CHECK (purpose IN ('link', 'login')),
  user_id    uuid REFERENCES users(id) ON DELETE CASCADE,
  address    text NOT NULL,
  domain     text NOT NULL,
  chain      text NOT NULL,
  message    text NOT NULL,
  issued_at  timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);
CREATE INDEX wallet_challenges_expiry_idx ON wallet_challenges (expires_at);

CREATE TABLE user_wallets (
  address       text PRIMARY KEY,
  user_id       uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  linked_at     timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE game_chain_links (
  id            uuid PRIMARY KEY,
  game_id       uuid NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('token', 'pool')),
  address       text NOT NULL,
  cluster       text NOT NULL CHECK (cluster IN ('mainnet-beta', 'devnet')),
  owner_program text NOT NULL,
  details       jsonb NOT NULL DEFAULT '{}',
  verified_at   timestamptz NOT NULL DEFAULT now(),
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (game_id, address)
);

CREATE TABLE provenance (
  version_id uuid PRIMARY KEY REFERENCES publications(id) ON DELETE CASCADE,
  game_id    uuid NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  spec_hash  text NOT NULL CHECK (char_length(spec_hash) = 64),
  memo       text NOT NULL,
  signature  text NOT NULL UNIQUE,
  signer     text NOT NULL,
  cluster    text NOT NULL,
  slot       bigint NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE attestations (
  id              uuid PRIMARY KEY,
  user_id         uuid REFERENCES users(id) ON DELETE CASCADE,
  score_id        uuid NOT NULL UNIQUE REFERENCES scores(id) ON DELETE CASCADE,
  payload         jsonb NOT NULL,
  payload_hash    text NOT NULL CHECK (char_length(payload_hash) = 64),
  attestor_pubkey text NOT NULL,
  signature       text NOT NULL,
  issued_at       timestamptz NOT NULL DEFAULT now(),
  anchor_signature text UNIQUE,
  anchored_at     timestamptz
);

CREATE TABLE payment_intents (
  id             uuid PRIMARY KEY,
  kind           text NOT NULL CHECK (kind IN ('paid_game', 'premium_template', 'cosmetic', 'tip')),
  buyer_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  payer_address  text NOT NULL,
  creator_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  product_id     uuid REFERENCES products(id) ON DELETE SET NULL,
  recipients     jsonb NOT NULL,
  total_lamports bigint NOT NULL CHECK (total_lamports > 0),
  amount_cents   integer NOT NULL CHECK (amount_cents > 0),
  memo           text NOT NULL,
  cluster        text NOT NULL CHECK (cluster = 'devnet'),
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'cancelled', 'expired')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,
  signature      text UNIQUE,
  order_id       uuid
);

-- Orders may now also be devnet demonstration payments, each tied to exactly one verified transaction.
ALTER TABLE orders DROP CONSTRAINT orders_mode_check;
ALTER TABLE orders ADD CONSTRAINT orders_mode_check CHECK (mode IN ('test', 'devnet'));
ALTER TABLE orders ADD COLUMN signature text UNIQUE;
ALTER TABLE orders ADD COLUMN intent_id uuid UNIQUE REFERENCES payment_intents(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN lamports bigint;
ALTER TABLE orders ADD CONSTRAINT orders_devnet_has_signature CHECK (mode <> 'devnet' OR signature IS NOT NULL);
