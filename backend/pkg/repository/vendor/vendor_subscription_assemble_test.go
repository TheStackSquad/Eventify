// backend/pkg/repository/vendor/vendor_subscription_assemble_test.go

package vendor

import (
    "database/sql"
    "testing"
    "time"

    "github.com/eventify/backend/pkg/models"
    "github.com/google/uuid"
)

func asmRow(period *int, source *string) *vendorWithSubscriptionRow {
    id, vendorID := uuid.New(), uuid.New()
    tier, status := "premium", "active"
    at := time.Date(2027, time.March, 1, 10, 0, 0, 0, time.UTC)
    auto, price, currency := false, int64(5_400_000), "NGN"
    return &vendorWithSubscriptionRow{
        SubID: &id, SubVendorID: &vendorID, SubTier: &tier, SubStatus: &status,
        SubStartsAt: &at, SubExpiresAt: sql.NullTime{Time: at.AddDate(0, 6, 0), Valid: true},
        SubAutoRenew: &auto, SubPrice: &price, SubCurrency: &currency,
        SubCreatedAt: &at, SubUpdatedAt: &at,
        SubPeriodMonths: period, SubSource: source,
    }
}

func TestAssembleVendorWithSubscription_CarriesPlanLengthAndSource(t *testing.T) {
    six, paid := 6, "paid"
    got := assembleVendorWithSubscription(asmRow(&six, &paid))
    if got.Subscription == nil || got.Subscription.PeriodMonths != 6 || got.Subscription.Source != models.SourcePaid {
        t.Fatalf("unexpected subscription: %+v", got.Subscription)
    }
}

func TestAssembleVendorWithSubscription_CarriesATrialSource(t *testing.T) {
    one, trial := 1, "trial"
    got := assembleVendorWithSubscription(asmRow(&one, &trial))
    if got.Subscription == nil || got.Subscription.Source != models.SourceTrial || got.Subscription.PeriodMonths != 1 {
        t.Fatalf("unexpected subscription: %+v", got.Subscription)
    }
}

func TestAssembleVendorWithSubscription_OldRowsReadAsAMonthlyPaidPlan(t *testing.T) {
    got := assembleVendorWithSubscription(asmRow(nil, nil))
    if got.Subscription == nil || got.Subscription.PeriodMonths != 1 || got.Subscription.Source != models.SourcePaid {
        t.Fatalf("unexpected defaults: %+v", got.Subscription)
    }
}

func TestAssembleVendorWithSubscription_NoSubscriptionIsFree(t *testing.T) {
    got := assembleVendorWithSubscription(&vendorWithSubscriptionRow{})
    if got.Subscription != nil || got.Features != models.GetFeatures(models.TierFree) {
        t.Fatalf("unexpected result: %+v", got)
    }
}