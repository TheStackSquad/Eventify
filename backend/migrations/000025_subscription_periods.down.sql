-- backend/migrations/000025_subscription_periods.down.sql

DROP TABLE IF EXISTS subscription_trials;

-- a rollback ends any running trial instead of leaving it looking like a paid plan
UPDATE subscriptions SET status = 'cancelled' WHERE source = 'trial' AND status = 'active';

DROP INDEX IF EXISTS idx_sp_subscription_applied;
ALTER TABLE subscription_payments
    DROP CONSTRAINT IF EXISTS sp_upgrade_from,
    DROP CONSTRAINT IF EXISTS sp_valid_kind,
    DROP CONSTRAINT IF EXISTS sp_valid_period,
    DROP COLUMN IF EXISTS covers_to,
    DROP COLUMN IF EXISTS covers_from,
    DROP COLUMN IF EXISTS from_tier,
    DROP COLUMN IF EXISTS kind,
    DROP COLUMN IF EXISTS period_months;

DROP INDEX IF EXISTS idx_subscriptions_one_trial_per_vendor;
ALTER TABLE subscriptions
    DROP CONSTRAINT IF EXISTS valid_source,
    DROP CONSTRAINT IF EXISTS valid_period_months,
    DROP COLUMN IF EXISTS source,
    DROP COLUMN IF EXISTS period_months;