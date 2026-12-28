// backend/pkg/models/subscription_columns_test.go

package models

import (
    "reflect"
    "testing"
)

func dbColumns(v interface{}) map[string]bool {
    out := map[string]bool{}
    rt := reflect.TypeOf(v)
    for i := 0; i < rt.NumField(); i++ {
        if tag := rt.Field(i).Tag.Get("db"); tag != "" {
            out[tag] = true
        }
    }
    return out
}

// Subscription is filled by SELECT *, so every column of the table needs a field: a missing one breaks the query.
func TestSubscriptionColumns_ModelMatchesTheTableExactly(t *testing.T) {
    table := []string{
        "id", "vendor_id", "tier", "status", "starts_at", "expires_at", "auto_renew", "price", "currency",
        "payment_reference", "payment_method", "last_payment_date", "next_payment_date", "created_at", "updated_at",
        "webhook_attempts", "reminder_7d_sent_at", "reminder_3d_sent_at", "reminder_1d_sent_at",
        "payment_success_sent_at", "expired_notice_sent_at", "period_months", "source",
    }
    got := dbColumns(Subscription{})
    for _, c := range table {
        if !got[c] {
            t.Errorf("Subscription has no field for the column %q", c)
        }
    }
    if len(got) != len(table) {
        t.Errorf("Subscription maps %d columns, the table has %d", len(got), len(table))
    }
}

func TestSubscriptionColumns_PaymentModelCarriesTheNewColumns(t *testing.T) {
    got := dbColumns(SubscriptionPayment{})
    for _, c := range []string{"period_months", "kind", "from_tier", "covers_from", "covers_to"} {
        if !got[c] {
            t.Errorf("SubscriptionPayment has no field for the column %q", c)
        }
    }
}

// Coverage the replaced pricing test file had.
func TestLegacy_PriceKoboRefusesFreeAndUnknownTiers(t *testing.T) {
    for _, tier := range []SubscriptionTier{TierFree, "gold", ""} {
        if _, ok := PriceKobo(tier); ok {
            t.Errorf("%q must not be purchasable", tier)
        }
    }
}

func TestLegacy_PlansMirrorTheTierFeatures(t *testing.T) {
    for _, plan := range GetPlans() {
        if plan.Features != GetFeatures(plan.Tier) {
            t.Errorf("%s: the plan features differ from the tier table", plan.Tier)
        }
    }
}