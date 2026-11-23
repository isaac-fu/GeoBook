ALTER TABLE bookings ADD COLUMN payment_required BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE bookings ADD COLUMN hold_expires_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN cancel_requested_at TIMESTAMPTZ;
ALTER TABLE bookings ADD CONSTRAINT bookings_status_check CHECK (status IN ('confirmed','cancelled','pending_payment','cancel_pending','expired'));
ALTER TABLE bookings ADD CONSTRAINT pending_hold_deadline_check CHECK (status<>'pending_payment' OR (payment_required AND hold_expires_at IS NOT NULL));
ALTER TABLE bookings DROP CONSTRAINT bookings_room_id_stay_excl;
ALTER TABLE bookings ADD CONSTRAINT bookings_room_id_stay_excl EXCLUDE USING gist
  (room_id WITH =, stay WITH &&) WHERE (status IN ('confirmed','pending_payment','cancel_pending'));
ALTER TABLE sandbox_payments ADD COLUMN session_started_at TIMESTAMPTZ;
ALTER TABLE sandbox_payments ADD COLUMN session_expires_at BIGINT;
-- Previously persisted intents may already have reached Stripe, even without a saved session ID.
UPDATE sandbox_payments SET session_started_at=created_at;
ALTER TABLE sandbox_payments ADD COLUMN next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE sandbox_payments ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sandbox_payments ADD COLUMN last_error TEXT;
ALTER TABLE sandbox_payments ADD COLUMN needs_review BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE sandbox_payments ADD COLUMN checked_at TIMESTAMPTZ;
ALTER TABLE sandbox_payments ADD COLUMN recovery_requested BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX payment_recovery_due_idx ON sandbox_payments(next_attempt_at) WHERE NOT needs_review;
