// backend/pkg/repository/subscription/subscription_settle_periods_integration_test.go
//
// Settlement of 6 and 12 month plans, upgrades and the Backstage Pass, against the real test database.

package subscription_test

import (
    "database/sql"
    "time"

    "github.com/eventify/backend/pkg/models"
    reposub "github.com/eventify/backend/pkg/repository/subscription"
    "github.com/eventify/backend/pkg/testhelper"
    "github.com/google/uuid"
    "github.com/jmoiron/sqlx"
)

const spDay = 24 * time.Hour

type spEnv struct {
    s  *SubscriptionRepoSuite
    db *sqlx.DB
}

func (s *SubscriptionRepoSuite) spNew() spEnv {
    return spEnv{s: s, db: testhelper.NewTestDB(s.T())}
}

type spSubRow struct {
    ID           uuid.UUID `db:"id"`
    Tier         string    `db:"tier"`
    Status       string    `db:"status"`
    Source       string    `db:"source"`
    PeriodMonths int       `db:"period_months"`
    Price        int64     `db:"price"`
    StartsAt     time.Time `db:"starts_at"`
    ExpiresAt    time.Time `db:"expires_at"`
}

type spLedgerRow struct {
    Status         string         `db:"status"`
    Kind           string         `db:"kind"`
    PeriodMonths   int            `db:"period_months"`
    SubscriptionID uuid.NullUUID  `db:"subscription_id"`
    CoversFrom     sql.NullTime   `db:"covers_from"`
    CoversTo       sql.NullTime   `db:"covers_to"`
    ReviewReason   sql.NullString `db:"review_reason"`
}

type spPay struct {
    Tier       models.SubscriptionTier
    Months     int
    Kind       models.PaymentKind
    FromTier   string
    Amount     int64
    CoversFrom time.Time
    CoversTo   time.Time
}

func (e spEnv) vendor() uuid.UUID {
    return testhelper.CreateTestVendor(e.s.T(), e.db, testhelper.VendorSeedOpts{})
}

// seed inserts a subscription row directly, with the plan length and source the older helper cannot set.
func (e spEnv) seed(vendorID uuid.UUID, tier, source, status string, months int, startsAt, expiresAt time.Time, price int64) uuid.UUID {
    id := uuid.New()
    _, err := e.db.Exec(`
        INSERT INTO subscriptions (id, vendor_id, tier, status, source, period_months, price, currency,
            payment_reference, starts_at, expires_at, last_payment_date, next_payment_date, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, 'NGN', $8, $9, $10, $9, $10, $9, $9)`,
        id, vendorID, tier, status, source, months, price, "SEED-"+id.String(), startsAt, expiresAt)
    e.s.Require().NoError(err)
    return id
}

func (e spEnv) pay(vendorID uuid.UUID, p spPay) string {
    ref := "SP-" + uuid.NewString()
    pay := &models.SubscriptionPayment{
        Reference: ref, VendorID: vendorID, Tier: p.Tier, AmountKobo: p.Amount, Currency: "NGN",
        PeriodMonths: p.Months, Kind: p.Kind,
    }
    if p.FromTier != "" {
        pay.FromTier = sql.NullString{String: p.FromTier, Valid: true}
    }
    if !p.CoversFrom.IsZero() {
        pay.CoversFrom = sql.NullTime{Time: p.CoversFrom, Valid: true}
    }
    if !p.CoversTo.IsZero() {
        pay.CoversTo = sql.NullTime{Time: p.CoversTo, Valid: true}
    }
    e.s.Require().NoError(e.s.repo.CreatePayment(e.s.ctx, pay))
    return ref
}

func (e spEnv) settle(ref string, paid int64, now time.Time) reposub.SettleOutcome {
    out, err := e.s.repo.SettlePayment(e.s.ctx, reposub.SettleInput{
        Reference: ref, PaidAmountKobo: paid, PaidCurrency: "NGN", Channel: "card", PaidAt: now, Now: now,
    })
    e.s.Require().NoError(err)
    return out
}

func (e spEnv) subs(vendorID uuid.UUID) []spSubRow {
    var rows []spSubRow
    e.s.Require().NoError(e.db.Select(&rows, `
        SELECT id, tier, status, source, period_months, price, starts_at, expires_at
        FROM subscriptions WHERE vendor_id = $1 ORDER BY created_at, id`, vendorID))
    return rows
}

func (e spEnv) active(vendorID uuid.UUID) spSubRow {
    var rows []spSubRow
    e.s.Require().NoError(e.db.Select(&rows, `
        SELECT id, tier, status, source, period_months, price, starts_at, expires_at
        FROM subscriptions WHERE vendor_id = $1 AND status = 'active'`, vendorID))
    e.s.Require().Len(rows, 1, "exactly one active subscription is expected")
    return rows[0]
}

func (e spEnv) ledger(ref string) spLedgerRow {
    var row spLedgerRow
    e.s.Require().NoError(e.db.Get(&row, `
        SELECT status, kind, period_months, subscription_id, covers_from, covers_to, review_reason
        FROM subscription_payments WHERE reference = $1`, ref))
    return row
}

func (e spEnv) vendorTier(vendorID uuid.UUID) string {
    var tier string
    e.s.Require().NoError(e.db.Get(&tier, `SELECT subscription_tier FROM vendors WHERE id = $1`, vendorID))
    return tier
}

// ---------------------------------------------------------------------------------------------------------------------------
// New plans and renewals

func (s *SubscriptionRepoSuite) TestSettlePeriods_NewSixMonthPlan() {
    e := s.spNew()
    vendorID := e.vendor()
    now := time.Now().UTC()
    ref := e.pay(vendorID, spPay{Tier: models.TierPremium, Months: 6, Amount: 5_400_000})

    s.Equal(reposub.SettleApplied, e.settle(ref, 5_400_000, now))

    sub := e.active(vendorID)
    wantEnd := models.NextExpiryMonths(now, time.Time{}, 6)
    s.Equal("premium", sub.Tier)
    s.Equal("paid", sub.Source)
    s.Equal(6, sub.PeriodMonths)
    s.Equal(int64(5_400_000), sub.Price)
    s.WithinDuration(wantEnd, sub.ExpiresAt, 2*time.Second)
    s.Equal("premium", e.vendorTier(vendorID))

    led := e.ledger(ref)
    s.Equal("applied", led.Status)
    s.Equal(sub.ID, led.SubscriptionID.UUID)
    s.Equal(6, led.PeriodMonths)
    s.Require().True(led.CoversFrom.Valid)
    s.Require().True(led.CoversTo.Valid)
    s.WithinDuration(now, led.CoversFrom.Time, 2*time.Second)
    s.WithinDuration(wantEnd, led.CoversTo.Time, 2*time.Second)
}

func (s *SubscriptionRepoSuite) TestSettlePeriods_NewTwelveMonthPlan() {
    e := s.spNew()
    vendorID := e.vendor()
    now := time.Now().UTC()
    ref := e.pay(vendorID, spPay{Tier: models.TierBasic, Months: 12, Amount: 3_350_000})

    s.Equal(reposub.SettleApplied, e.settle(ref, 3_350_000, now))

    sub := e.active(vendorID)
    s.Equal("basic", sub.Tier)
    s.Equal(12, sub.PeriodMonths)
    s.Equal(int64(3_350_000), sub.Price)
    s.WithinDuration(models.NextExpiryMonths(now, time.Time{}, 12), sub.ExpiresAt, 2*time.Second)
    s.Equal("basic", e.vendorTier(vendorID))
}

func (s *SubscriptionRepoSuite) TestSettlePeriods_RenewalExtendsByThePlanLength() {
    e := s.spNew()
    vendorID := e.vendor()
    now := time.Now().UTC()
    first := e.pay(vendorID, spPay{Tier: models.TierPremium, Months: 1, Amount: 1_000_000})
    s.Equal(reposub.SettleApplied, e.settle(first, 1_000_000, now))
    before := e.active(vendorID)

    second := e.pay(vendorID, spPay{Tier: models.TierPremium, Months: 6, Amount: 5_400_000})
    s.Equal(reposub.SettleApplied, e.settle(second, 5_400_000, now))

    after := e.active(vendorID)
    s.Equal(before.ID, after.ID, "a renewal extends the same row")
    s.Len(e.subs(vendorID), 1)
    s.WithinDuration(models.NextExpiryMonths(now, before.ExpiresAt, 6), after.ExpiresAt, 2*time.Second)
    s.Equal(6, after.PeriodMonths)
    s.Equal(int64(5_400_000), after.Price)
    led := e.ledger(second)
    s.Require().True(led.CoversFrom.Valid)
    s.WithinDuration(before.ExpiresAt, led.CoversFrom.Time, 2*time.Second)
    s.WithinDuration(after.ExpiresAt, led.CoversTo.Time, 2*time.Second)
}

func (s *SubscriptionRepoSuite) TestSettlePeriods_ALapsedPlanIsExpiredAndReplaced() {
    e := s.spNew()
    vendorID := e.vendor()
    now := time.Now().UTC()
    oldID := e.seed(vendorID, "premium", "paid", "active", 1, now.Add(-40*spDay), now.Add(-time.Hour), 1_000_000)
    ref := e.pay(vendorID, spPay{Tier: models.TierFeatured, Months: 12, Amount: 22_500_000})

    s.Equal(reposub.SettleApplied, e.settle(ref, 22_500_000, now))

    subs := e.subs(vendorID)
    s.Require().Len(subs, 2)
    for _, row := range subs {
        if row.ID == oldID {
            s.Equal("expired", row.Status)
        }
    }
    sub := e.active(vendorID)
    s.NotEqual(oldID, sub.ID)
    s.Equal("featured", sub.Tier)
    s.Equal(12, sub.PeriodMonths)
    s.WithinDuration(models.NextExpiryMonths(now, time.Time{}, 12), sub.ExpiresAt, 2*time.Second)
    s.Equal("featured", e.vendorTier(vendorID))
}

// ---------------------------------------------------------------------------------------------------------------------------
// Upgrades

func (s *SubscriptionRepoSuite) TestSettlePeriods_UpgradeRaisesTheTierAndKeepsTheEndDate() {
    e := s.spNew()
    vendorID := e.vendor()
    now := time.Now().UTC()
    buy := e.pay(vendorID, spPay{Tier: models.TierPremium, Months: 6, Amount: 5_400_000})
    s.Equal(reposub.SettleApplied, e.settle(buy, 5_400_000, now))
    sub := e.active(vendorID)

    up := e.pay(vendorID, spPay{
        Tier: models.TierFeatured, Months: 6, Kind: models.PaymentUpgrade, FromTier: "premium",
        Amount: 7_800_000, CoversFrom: now, CoversTo: sub.ExpiresAt,
    })
    s.Equal(reposub.SettleApplied, e.settle(up, 7_800_000, now))

    after := e.active(vendorID)
    s.Equal(sub.ID, after.ID, "an upgrade changes the running row")
    s.Equal("featured", after.Tier)
    s.Equal(6, after.PeriodMonths)
    s.True(after.ExpiresAt.Equal(sub.ExpiresAt), "the end date does not move")
    s.Equal(int64(13_200_000), after.Price, "the plan price becomes the new tier's price for the running plan length")
    s.Equal("featured", e.vendorTier(vendorID))
    led := e.ledger(up)
    s.Equal("applied", led.Status)
    s.Equal("upgrade", led.Kind)
    s.Equal(sub.ID, led.SubscriptionID.UUID)
}

func (s *SubscriptionRepoSuite) TestSettlePeriods_UpgradeWhenTheEndDateMovedIsHeldForReview() {
    e := s.spNew()
    vendorID := e.vendor()
    now := time.Now().UTC()
    buy := e.pay(vendorID, spPay{Tier: models.TierPremium, Months: 6, Amount: 5_400_000})
    s.Equal(reposub.SettleApplied, e.settle(buy, 5_400_000, now))
    sub := e.active(vendorID)

    up := e.pay(vendorID, spPay{
        Tier: models.TierFeatured, Months: 6, Kind: models.PaymentUpgrade, FromTier: "premium",
        Amount: 7_800_000, CoversFrom: now, CoversTo: sub.ExpiresAt.Add(-48 * time.Hour), // priced for an end date that is no longer true
    })
    s.Equal(reposub.SettleNeedsReview, e.settle(up, 7_800_000, now))

    led := e.ledger(up)
    s.Equal("needs_review", led.Status)
    s.Contains(led.ReviewReason.String, "end date")
    after := e.active(vendorID)
    s.Equal("premium", after.Tier, "nothing is applied to the running plan")
    s.True(after.ExpiresAt.Equal(sub.ExpiresAt))
}

func (s *SubscriptionRepoSuite) TestSettlePeriods_UpgradeWithNoRunningPlanIsHeldForReview() {
    e := s.spNew()
    vendorID := e.vendor()
    now := time.Now().UTC()
    up := e.pay(vendorID, spPay{
        Tier: models.TierFeatured, Months: 1, Kind: models.PaymentUpgrade, FromTier: "premium",
        Amount: 1_000_000, CoversFrom: now, CoversTo: now.Add(20 * spDay),
    })

    s.Equal(reposub.SettleNeedsReview, e.settle(up, 1_000_000, now))

    led := e.ledger(up)
    s.Equal("needs_review", led.Status)
    s.Contains(led.ReviewReason.String, "no plan is running")
    s.Empty(e.subs(vendorID), "no plan may be created out of an upgrade payment")
}

func (s *SubscriptionRepoSuite) TestSettlePeriods_UpgradeWhileOnlyTheTrialRunsIsHeldForReview() {
    e := s.spNew()
    vendorID := e.vendor()
    now := time.Now().UTC()
    trialEnd := now.Add(3 * spDay)
    e.seed(vendorID, "premium", "trial", "active", 1, now.Add(-4*spDay), trialEnd, 0)
    up := e.pay(vendorID, spPay{
        Tier: models.TierFeatured, Months: 1, Kind: models.PaymentUpgrade, FromTier: "premium",
        Amount: 1_000_000, CoversFrom: now, CoversTo: trialEnd,
    })

    s.Equal(reposub.SettleNeedsReview, e.settle(up, 1_000_000, now))

    led := e.ledger(up)
    s.Equal("needs_review", led.Status)
    s.Contains(led.ReviewReason.String, "Backstage Pass")
    s.Equal("trial", e.active(vendorID).Source, "the pass keeps running")
}

// ---------------------------------------------------------------------------------------------------------------------------
// The Backstage Pass

func (s *SubscriptionRepoSuite) TestSettlePeriods_BuyingDuringTheTrialEndsItAndStartsThePaidPlan() {
    e := s.spNew()
    vendorID := e.vendor()
    now := time.Now().UTC()
    trialID := e.seed(vendorID, "premium", "trial", "active", 1, now.Add(-4*spDay), now.Add(3*spDay), 0)
    ref := e.pay(vendorID, spPay{Tier: models.TierBasic, Months: 12, Amount: 3_350_000})

    s.Equal(reposub.SettleApplied, e.settle(ref, 3_350_000, now))

    subs := e.subs(vendorID)
    s.Require().Len(subs, 2)
    var trialRow, paidRow *spSubRow
    for i := range subs {
        if subs[i].ID == trialID {
            trialRow = &subs[i]
        } else {
            paidRow = &subs[i]
        }
    }
    s.Require().NotNil(trialRow)
    s.Require().NotNil(paidRow)
    s.Equal("cancelled", trialRow.Status, "the pass ends the moment a plan is bought")
    s.Equal("active", paidRow.Status)
    s.Equal("basic", paidRow.Tier)
    s.Equal("paid", paidRow.Source)
    s.Equal(12, paidRow.PeriodMonths)
    s.WithinDuration(models.NextExpiryMonths(now, time.Time{}, 12), paidRow.ExpiresAt, 2*time.Second)
    s.Equal("basic", e.vendorTier(vendorID))
}

// ---------------------------------------------------------------------------------------------------------------------------
// What must not change

func (s *SubscriptionRepoSuite) TestSettlePeriods_AnotherTierWhileActiveIsHeldForReview() {
    e := s.spNew()
    vendorID := e.vendor()
    now := time.Now().UTC()
    e.seed(vendorID, "premium", "paid", "active", 1, now.Add(-5*spDay), now.Add(25*spDay), 1_000_000)
    ref := e.pay(vendorID, spPay{Tier: models.TierBasic, Months: 1, Amount: 350_000})

    s.Equal(reposub.SettleNeedsReview, e.settle(ref, 350_000, now))

    led := e.ledger(ref)
    s.Equal("needs_review", led.Status)
    s.Contains(led.ReviewReason.String, "paid basic while premium is active")
    s.Equal("premium", e.active(vendorID).Tier)
}

func (s *SubscriptionRepoSuite) TestSettlePeriods_ASecondSettlementOfTheSamePaymentChangesNothing() {
    e := s.spNew()
    vendorID := e.vendor()
    now := time.Now().UTC()
    ref := e.pay(vendorID, spPay{Tier: models.TierPremium, Months: 1, Amount: 1_000_000})

    s.Equal(reposub.SettleApplied, e.settle(ref, 1_000_000, now))
    first := e.active(vendorID)
    s.Equal(reposub.SettleAlreadyApplied, e.settle(ref, 1_000_000, now))

    s.Len(e.subs(vendorID), 1)
    s.True(e.active(vendorID).ExpiresAt.Equal(first.ExpiresAt))
}

func (s *SubscriptionRepoSuite) TestSettlePeriods_APaymentOfTheWrongAmountIsHeldForReview() {
    e := s.spNew()
    vendorID := e.vendor()
    now := time.Now().UTC()
    ref := e.pay(vendorID, spPay{Tier: models.TierPremium, Months: 6, Amount: 5_400_000})

    s.Equal(reposub.SettleNeedsReview, e.settle(ref, 100, now))

    led := e.ledger(ref)
    s.Equal("needs_review", led.Status)
    s.Contains(led.ReviewReason.String, "paid 100 NGN, expected 5400000 NGN")
    s.Empty(e.subs(vendorID))
}

// ---------------------------------------------------------------------------------------------------------------------------
// The ledger

func (s *SubscriptionRepoSuite) TestCreatePayment_StoresPlanLengthKindAndCoverage() {
    e := s.spNew()
    vendorID := e.vendor()
    from := time.Now().UTC()
    to := from.Add(90 * spDay)
    ref := e.pay(vendorID, spPay{
        Tier: models.TierFeatured, Months: 6, Kind: models.PaymentUpgrade, FromTier: "premium",
        Amount: 3_900_000, CoversFrom: from, CoversTo: to,
    })

    got, err := s.repo.GetPaymentByReference(s.ctx, ref)
    s.Require().NoError(err)
    s.Equal(6, got.PeriodMonths)
    s.Equal(models.PaymentUpgrade, got.Kind)
    s.Equal("premium", got.FromTier.String)
    s.Require().True(got.CoversFrom.Valid)
    s.WithinDuration(from, got.CoversFrom.Time, 2*time.Second)
    s.WithinDuration(to, got.CoversTo.Time, 2*time.Second)
}

func (s *SubscriptionRepoSuite) TestCreatePayment_DefaultsToAMonthlyPurchase() {
    e := s.spNew()
    vendorID := e.vendor()
    ref := e.pay(vendorID, spPay{Tier: models.TierBasic, Amount: 350_000})

    got, err := s.repo.GetPaymentByReference(s.ctx, ref)
    s.Require().NoError(err)
    s.Equal(1, got.PeriodMonths)
    s.Equal(models.PaymentPurchase, got.Kind)
    s.False(got.FromTier.Valid)
}