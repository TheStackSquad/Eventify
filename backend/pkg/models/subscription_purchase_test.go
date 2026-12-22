// backend/pkg/models/subscription_purchase_test.go

package models

import (
    "errors"
    "testing"
    "time"
)

var ppNow = time.Date(2027, time.March, 1, 10, 0, 0, 0, time.UTC)

func ppAt(days int) time.Time { return ppNow.AddDate(0, 0, days) }

func ppRow(tier SubscriptionTier, source string, expires time.Time) *ActiveSub {
    return &ActiveSub{Tier: tier, Source: source, StartsAt: expires.AddDate(0, -1, 0), ExpiresAt: expires, PeriodMonths: 1, PriceKobo: 1_000_000}
}

func ppRunning() (*ActiveSub, []PaymentSlice) {
    row := &ActiveSub{Tier: TierPremium, Source: SourcePaid, StartsAt: upDay(0), ExpiresAt: upDay(180), PeriodMonths: 6, PriceKobo: 5_400_000}
    return row, []PaymentSlice{upBuy(5_400_000, 6, 0, 180)}
}

func TestPlanPurchase_ANewPlanWhenNothingIsRunning(t *testing.T) {
    p, err := PlanPurchase(TierPremium, 6, nil, nil, ppNow)
    if err != nil {
        t.Fatal(err)
    }
    if p.Kind != PurchaseNew || p.Tier != TierPremium || p.PeriodMonths != 6 || p.AmountKobo != 5_400_000 {
        t.Errorf("unexpected plan: %+v", p)
    }
    if !p.CoversFrom.Equal(ppNow) || !p.CoversTo.Equal(NextExpiryMonths(ppNow, time.Time{}, 6)) {
        t.Errorf("covers %s to %s", p.CoversFrom, p.CoversTo)
    }
    if p.ConvertsTrial || p.Upgrade != nil {
        t.Errorf("a first plan converts no trial and carries no upgrade: %+v", p)
    }
}

func TestPlanPurchase_ALapsedPlanCountsAsNone(t *testing.T) {
    lapsed := ppRow(TierPremium, SourcePaid, ppNow.Add(-time.Hour))
    p, err := PlanPurchase(TierBasic, 1, lapsed, nil, ppNow)
    if err != nil {
        t.Fatal(err)
    }
    if p.Kind != PurchaseNew || p.AmountKobo != 350_000 || !p.CoversFrom.Equal(ppNow) {
        t.Errorf("unexpected plan: %+v", p)
    }
}

func TestPlanPurchase_TheSameTierRenewsFromTheCurrentEnd(t *testing.T) {
    end := time.Date(2027, time.April, 15, 10, 0, 0, 0, time.UTC)
    p, err := PlanPurchase(TierPremium, 12, ppRow(TierPremium, SourcePaid, end), nil, ppNow)
    if err != nil {
        t.Fatal(err)
    }
    if p.Kind != PurchaseRenew || p.AmountKobo != 9_500_000 || p.PeriodMonths != 12 {
        t.Errorf("unexpected plan: %+v", p)
    }
    if !p.CoversFrom.Equal(end) || !p.CoversTo.Equal(time.Date(2028, time.April, 15, 10, 0, 0, 0, time.UTC)) {
        t.Errorf("covers %s to %s", p.CoversFrom, p.CoversTo)
    }
}

func TestPlanPurchase_AHigherTierIsAnUpgradeAtTheQuotedPrice(t *testing.T) {
    row, slices := ppRunning()
    p, err := PlanPurchase(TierFeatured, 12, row, slices, upDay(90))
    if err != nil {
        t.Fatal(err)
    }
    if p.Kind != PurchaseUpgrade || p.Tier != TierFeatured || p.FromTier != TierPremium || p.AmountKobo != 3_900_000 {
        t.Errorf("unexpected plan: %+v", p)
    }
    if p.PeriodMonths != 6 {
        t.Errorf("an upgrade keeps the running plan length, got %d", p.PeriodMonths)
    }
    if !p.CoversFrom.Equal(upDay(90)) || !p.CoversTo.Equal(upDay(180)) {
        t.Errorf("an upgrade keeps the end date: covers %s to %s", p.CoversFrom, p.CoversTo)
    }
    if p.Upgrade == nil || p.Upgrade.CreditKobo != 2_700_000 || p.Upgrade.NewValueKobo != 6_600_000 {
        t.Errorf("the working must be carried: %+v", p.Upgrade)
    }
}

func TestPlanPurchase_AnUpgradeIgnoresTheRequestedLength(t *testing.T) {
    row, slices := ppRunning()
    for _, months := range []int{0, -1, 12, 99} {
        p, err := PlanPurchase(TierFeatured, months, row, slices, upDay(90))
        if err != nil || p.AmountKobo != 3_900_000 {
            t.Errorf("months %d: got %+v, %v", months, p, err)
        }
    }
}

func TestPlanPurchase_NoDowngradeWhileAPlanRuns(t *testing.T) {
    row := ppRow(TierFeatured, SourcePaid, ppAt(30))
    for _, tier := range []SubscriptionTier{TierPremium, TierBasic} {
        if _, err := PlanPurchase(tier, 1, row, nil, ppNow); !errors.Is(err, ErrDowngradeNotAllowed) {
            t.Errorf("%s while featured runs: got %v, want ErrDowngradeNotAllowed", tier, err)
        }
    }
}

func TestPlanPurchase_AnyPurchaseEndsTheTrialAndStartsNow(t *testing.T) {
    trial := ppRow(TierPremium, SourceTrial, ppAt(3))
    cases := []struct {
        tier   SubscriptionTier
        months int
    }{{TierBasic, 1}, {TierPremium, 6}, {TierFeatured, 12}}
    for _, c := range cases {
        p, err := PlanPurchase(c.tier, c.months, trial, nil, ppNow)
        if err != nil {
            t.Fatalf("%s: %v", c.tier, err)
        }
        if p.Kind != PurchaseNew || !p.ConvertsTrial || !p.CoversFrom.Equal(ppNow) || !p.CoversTo.Equal(NextExpiryMonths(ppNow, time.Time{}, c.months)) {
            t.Errorf("%s: unexpected plan %+v", c.tier, p)
        }
    }
}

func TestPlanPurchase_UnknownLengthsAreRefusedForNewAndRenewal(t *testing.T) {
    renewing := ppRow(TierPremium, SourcePaid, ppAt(30))
    for _, months := range []int{0, 2, 24, -6} {
        if _, err := PlanPurchase(TierPremium, months, nil, nil, ppNow); !errors.Is(err, ErrInvalidPlanLength) {
            t.Errorf("new, %d months: got %v", months, err)
        }
        if _, err := PlanPurchase(TierPremium, months, renewing, nil, ppNow); !errors.Is(err, ErrInvalidPlanLength) {
            t.Errorf("renewal, %d months: got %v", months, err)
        }
    }
}

func TestPlanPurchase_FreeAndUnknownTiersCannotBeBought(t *testing.T) {
    for _, tier := range []SubscriptionTier{TierFree, "gold", ""} {
        if _, err := PlanPurchase(tier, 1, nil, nil, ppNow); !errors.Is(err, ErrTierNotPurchasable) {
            t.Errorf("%q: got %v, want ErrTierNotPurchasable", tier, err)
        }
    }
}

func TestPlanPurchase_AnUpgradeFallsBackToTheRowWhenThereIsNoLedger(t *testing.T) {
    row, _ := ppRunning()
    p, err := PlanPurchase(TierFeatured, 6, row, nil, upDay(90))
    if err != nil || p.AmountKobo != 3_900_000 {
        t.Fatalf("got %+v, %v", p, err)
    }
}

func TestPlanPurchase_ALegacyRowWithoutALengthCountsAsMonthly(t *testing.T) {
    row := &ActiveSub{Tier: TierBasic, Source: SourcePaid, StartsAt: upDay(0), ExpiresAt: upDay(30), PeriodMonths: 0, PriceKobo: 350_000}
    p, err := PlanPurchase(TierPremium, 1, row, nil, upDay(15))
    if err != nil {
        t.Fatal(err)
    }
    if p.AmountKobo != 325_000 || p.PeriodMonths != 1 {
        t.Errorf("got %+v", p)
    }
}