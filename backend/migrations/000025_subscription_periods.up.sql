-- backend/migrations/000025_subscription_periods.up.sql
-- Plan length (1, 6 or 12 months), what a payment is for (a purchase or an upgrade) and the free trial (the Backstage Pass).

ALTER TABLE subscriptions
    ADD COLUMN IF NOT EXISTS period_months smallint    NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS source        varchar(10) NOT NULL DEFAULT 'paid';

ALTER TABLE subscriptions
    ADD CONSTRAINT valid_period_months CHECK (period_months IN (1, 6, 12)),
    ADD CONSTRAINT valid_source        CHECK (source IN ('paid', 'trial'));

-- a vendor can have at most one trial row, ever
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_one_trial_per_vendor
    ON subscriptions (vendor_id) WHERE source = 'trial';

ALTER TABLE subscription_payments
    ADD COLUMN IF NOT EXISTS period_months smallint    NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS kind          varchar(10) NOT NULL DEFAULT 'purchase',
    ADD COLUMN IF NOT EXISTS from_tier     varchar(20),
    ADD COLUMN IF NOT EXISTS covers_from   timestamptz,
    ADD COLUMN IF NOT EXISTS covers_to     timestamptz;

ALTER TABLE subscription_payments
    ADD CONSTRAINT sp_valid_period CHECK (period_months IN (1, 6, 12)),
    ADD CONSTRAINT sp_valid_kind   CHECK (kind IN ('purchase', 'upgrade')),
    ADD CONSTRAINT sp_upgrade_from CHECK (kind = 'purchase' OR from_tier IN ('basic', 'premium'));

CREATE INDEX IF NOT EXISTS idx_sp_subscription_applied
    ON subscription_payments (subscription_id) WHERE status = 'applied';

-- one trial per owner, kept even if the account or the vendor is deleted later, so it cannot be claimed twice
CREATE TABLE IF NOT EXISTS subscription_trials (
    owner_id   uuid        PRIMARY KEY,
    vendor_id  uuid        NOT NULL UNIQUE,
    granted_at timestamptz NOT NULL DEFAULT now()
);