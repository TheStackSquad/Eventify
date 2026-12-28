//backend/pkg/repository/subscription/queries_settle.go

package subscription

import (
    "context"
    "database/sql"
    "errors"
    "fmt"

    "github.com/eventify/backend/pkg/models"
    "github.com/google/uuid"
    "github.com/jmoiron/sqlx"
)

// SettlePayment applies a Paystack-verified payment exactly once.
//
// This function only locks, reads and writes. What the payment means (a new plan, a renewal, an upgrade, the end of the Backstage Pass,
// or a case for a person to look at) is decided by models.DecideSettle from what the ledger recorded at checkout and from the plan that
// is running now, so the rules live in one tested place.
func (r *subscriptionRepository) SettlePayment(ctx context.Context, in SettleInput) (SettleOutcome, error) {
    var outcome SettleOutcome

    err := r.RunInTransaction(ctx, func(tx *sqlx.Tx) error {
        // 1. Lock the ledger row: a webhook and a verify call for the same reference queue here, and the loser sees 'applied'.
        var p models.SubscriptionPayment
        err := tx.GetContext(ctx, &p,
            `SELECT `+paymentColumns+` FROM subscription_payments WHERE reference = $1 FOR UPDATE`, in.Reference)
        if errors.Is(err, sql.ErrNoRows) {
            return ErrPaymentNotFound
        }
        if err != nil {
            return err
        }
        switch p.Status {
        case models.PaymentApplied:
            outcome = SettleAlreadyApplied
            return nil
        case models.PaymentNeedsReview:
            outcome = SettleNeedsReview // manual resolution only
            return nil
        }

        // 2. What Paystack collected must equal what the server priced.
        if in.PaidAmountKobo != p.AmountKobo || in.PaidCurrency != p.Currency {
            outcome = SettleNeedsReview
            return flagForReview(ctx, tx, in, fmt.Sprintf("paid %d %s, expected %d %s",
                in.PaidAmountKobo, in.PaidCurrency, p.AmountKobo, p.Currency))
        }

        // 3. Serialise per vendor so two payments can't both create an active row, then read the plan that is running.
        var lockedVendor uuid.UUID
        if err := tx.QueryRowContext(ctx, `SELECT id FROM vendors WHERE id = $1 FOR NO KEY UPDATE`, p.VendorID).Scan(&lockedVendor); err != nil {
            return fmt.Errorf("lock vendor: %w", err)
        }
        var active models.Subscription
        err = tx.GetContext(ctx, &active,
            `SELECT * FROM subscriptions WHERE vendor_id = $1 AND status = 'active' FOR UPDATE`, p.VendorID)
        hasActive := err == nil
        if err != nil && !errors.Is(err, sql.ErrNoRows) {
            return err
        }

        // 4. Decide what the payment means.
        var running *models.ActiveSub
        if hasActive {
            running = &models.ActiveSub{
                Tier: active.Tier, Source: active.Source, StartsAt: active.StartsAt,
                PeriodMonths: active.PeriodMonths, PriceKobo: active.Price,
            }
            if active.ExpiresAt.Valid {
                running.ExpiresAt = active.ExpiresAt.Time
            }
        }
        intent := models.PaidIntent{
            Kind: p.Kind, Tier: p.Tier, PeriodMonths: p.PeriodMonths,
            FromTier: models.SubscriptionTier(p.FromTier.String),
        }
        if intent.Kind == "" {
            intent.Kind = models.PaymentPurchase
        }
        if intent.PeriodMonths == 0 {
            intent.PeriodMonths = models.PeriodMonthly
        }
        if p.CoversFrom.Valid {
            intent.CoversFrom = p.CoversFrom.Time
        }
        if p.CoversTo.Valid {
            intent.CoversTo = p.CoversTo.Time
        }
        action := models.DecideSettle(intent, running, in.Now)
        if action.Do == models.SettleReview {
            outcome = SettleNeedsReview
            return flagForReview(ctx, tx, in, action.ReviewReason)
        }

        // 5. A lapsed row, or the Backstage Pass, gives way first so a fresh row can take its place.
        if action.ExpireLapsed {
            if _, err := tx.ExecContext(ctx, `UPDATE subscriptions SET status = 'expired' WHERE id = $1`, active.ID); err != nil {
                return err
            }
        }
        if action.CancelTrial {
            if _, err := tx.ExecContext(ctx, `UPDATE subscriptions SET status = 'cancelled' WHERE id = $1`, active.ID); err != nil {
                return err
            }
        }

        // 6. Apply it.
        subID := active.ID
        switch action.Do {
        case models.SettleCreate:
            subID = uuid.New()
            _, err = tx.ExecContext(ctx, `
                INSERT INTO subscriptions (id, vendor_id, tier, status, source, period_months, starts_at, expires_at, auto_renew,
                    price, currency, payment_reference, payment_method, last_payment_date, next_payment_date, created_at, updated_at)
                VALUES ($1, $2, $3, 'active', 'paid', $4, $5, $6, false, $7, $8, $9, $10, $5, $6, $5, $5)`,
                subID, p.VendorID, p.Tier, intent.PeriodMonths, in.Now, action.NewExpiry, p.AmountKobo, p.Currency, in.Reference, in.Channel)
        case models.SettleRenew:
            _, err = tx.ExecContext(ctx, `
                UPDATE subscriptions
                SET payment_reference = $2, payment_method = $3, last_payment_date = $4,
                    expires_at = $5, next_payment_date = $5, price = $6, period_months = $7,
                    payment_success_sent_at = NULL, reminder_7d_sent_at = NULL, reminder_3d_sent_at = NULL,
                    reminder_1d_sent_at = NULL, expired_notice_sent_at = NULL
                WHERE id = $1`,
                subID, in.Reference, in.Channel, in.Now, action.NewExpiry, p.AmountKobo, intent.PeriodMonths)
        case models.SettleUpgrade:
            months := active.PeriodMonths
            if !models.ValidPeriod(months) {
                months = models.PeriodMonthly
            }
            price, ok := models.PriceForPeriodKobo(p.Tier, months)
            if !ok {
                price = p.AmountKobo
            }
            _, err = tx.ExecContext(ctx, `
                UPDATE subscriptions
                SET tier = $2, payment_reference = $3, payment_method = $4, last_payment_date = $5, price = $6
                WHERE id = $1`,
                subID, p.Tier, in.Reference, in.Channel, in.Now, price)
        default:
            return fmt.Errorf("unknown settlement action %q", action.Do)
        }
        if err != nil {
            return err
        }

        // 7. Close the ledger row.
        _, err = tx.ExecContext(ctx, `
            UPDATE subscription_payments
            SET status = 'applied', subscription_id = $2, paid_amount_kobo = $3, paid_currency = $4,
                channel = $5, paid_at = $6, applied_at = $7, covers_from = $8, covers_to = $9
            WHERE reference = $1`,
            in.Reference, subID, in.PaidAmountKobo, in.PaidCurrency, in.Channel, in.PaidAt, in.Now, action.CoversFrom, action.CoversTo)
        outcome = SettleApplied
        return err
    })
    if err != nil {
        return "", err
    }
    return outcome, nil
}

// flagForReview records the anomaly and commits: the money was received, so
// the row must survive. Nothing else is touched.
func flagForReview(ctx context.Context, tx *sqlx.Tx, in SettleInput, reason string) error {
    _, err := tx.ExecContext(ctx, `
        UPDATE subscription_payments
        SET status = 'needs_review', review_reason = $2, paid_amount_kobo = $3,
            paid_currency = $4, channel = $5, paid_at = $6
        WHERE reference = $1`,
        in.Reference, reason, in.PaidAmountKobo, in.PaidCurrency, in.Channel, in.PaidAt)
    return err
}