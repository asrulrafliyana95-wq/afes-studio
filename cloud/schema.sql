BEGIN;

CREATE TABLE IF NOT EXISTS afes_users (
  id uuid PRIMARY KEY,
  google_sub text NOT NULL UNIQUE,
  email text NOT NULL,
  display_name text NOT NULL,
  picture_url text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS afes_sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES afes_users(id) ON DELETE CASCADE,
  token_hash char(64) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS afes_sessions_user_idx ON afes_sessions(user_id);
CREATE INDEX IF NOT EXISTS afes_sessions_expiry_idx ON afes_sessions(expires_at);

CREATE TABLE IF NOT EXISTS afes_wallets (
  user_id uuid PRIMARY KEY REFERENCES afes_users(id) ON DELETE CASCADE,
  credit_units bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS afes_wallet_ledger (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES afes_users(id) ON DELETE RESTRICT,
  idempotency_key text NOT NULL,
  entry_type text NOT NULL CHECK (entry_type IN ('purchase','subscription_grant','ai_usage','refund','adjustment')),
  delta_credits bigint NOT NULL CHECK (delta_credits <> 0),
  balance_after bigint NOT NULL,
  description text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS afes_wallet_ledger_user_time_idx ON afes_wallet_ledger(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS afes_paddle_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS afes_paddle_transactions (
  paddle_transaction_id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES afes_users(id) ON DELETE RESTRICT,
  paddle_subscription_id text,
  credits_granted bigint NOT NULL DEFAULT 0,
  status text NOT NULL,
  currency_code text,
  total_amount text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS afes_paddle_transactions_user_idx ON afes_paddle_transactions(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS afes_subscriptions (
  paddle_subscription_id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES afes_users(id) ON DELETE RESTRICT,
  status text NOT NULL,
  price_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  current_period_start timestamptz,
  current_period_end timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS afes_subscriptions_user_idx ON afes_subscriptions(user_id);

CREATE TABLE IF NOT EXISTS afes_ai_usage (
  request_id text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES afes_users(id) ON DELETE RESTRICT,
  usage_mode text NOT NULL CHECK (usage_mode IN ('afes_wallet','byok')),
  provider text NOT NULL,
  model text NOT NULL,
  input_tokens bigint NOT NULL DEFAULT 0,
  output_tokens bigint NOT NULL DEFAULT 0,
  charged_credits bigint NOT NULL DEFAULT 0,
  provider_cost_microusd bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS afes_ai_usage_user_time_idx ON afes_ai_usage(user_id, created_at DESC);

COMMIT;
