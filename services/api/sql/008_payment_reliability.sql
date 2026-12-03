ALTER TABLE sandbox_payments ADD COLUMN return_url TEXT;
ALTER TABLE sandbox_payments ADD COLUMN payment_intent_id TEXT;
CREATE INDEX sandbox_payment_intent_idx ON sandbox_payments(payment_intent_id);
CREATE TABLE payment_rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
