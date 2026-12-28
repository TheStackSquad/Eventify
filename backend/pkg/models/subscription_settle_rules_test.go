// backend/pkg/models/subscription_settle_rules_test.go

package models

import (
    "testing"
    "time"
)

func srBuy(tier SubscriptionTier, months int) PaidIntent {
    return PaidIntent{Kind: PaymentPurchase, Tier: tier, PeriodMonths: months}
}

func srUp(from, to SubscriptionTier, coversTo time.Time) PaidIntent {
    return PaidIntent{Kind: PaymentUpgrade, Tier: to, FromTier: from, PeriodMonths: 6, CoversFrom: ppNow.Add(-10 * time.Minute), CoversTo: coversTo}
}

func srWantReview(t *testing.T, a SettleAction) {
    t.Helper()
    if a.Do != SettleReview || a.ReviewReason == "" {
        t.Fatalf("want a review with a reason, got %+v", a)
    }
    if a.ExpireLapsed || a.CancelTrial {
        t.Errorf("a review must change nothing else: %+v", a)
    }
}

func TestDecideSettle_AFirstPurchaseCreatesAPlan(t *testing.T) {
    a := DecideSettle(srBuy(TierPremium, 6), nil, ppNow)
    want := NextExpiryMonths(ppNow, time.Time{}, 6)
    if a.Do != SettleCreate || a.ExpireLapsed || a.CancelTrial || !a.NewExpiry.Equal(want) || !a.CoversFrom.Equal(ppNow) || !a.CoversTo.Equal(want) {
        t.Errorf("got %+v", a)
    }
}

func TestDecideSettle_ALapsedRowIsExpiredFirst(t *testing.T) {
    lapsed := ppRow(TierPremium, SourcePaid, ppNow.Add(-time.Hour))
    a := DecideSettle(srBuy(TierBasic, 1), lapsed, ppNow)
    if a.Do != SettleCreate || !a.ExpireLapsed || a.CancelTrial {
        t.Errorf("got %+v", a)
    }
}

func TestDecideSettle_TheSameTierRenewsFromTheEnd(t *testing.T) {
    end := ppAt(20)
    a := DecideSettle(srBuy(TierPremium, 12), ppRow(TierPremium, SourcePaid, end), ppNow)
    want := NextExpiryMonths(ppNow, end, 12)
    if a.Do != SettleRenew || !a.NewExpiry.Equal(want) || !a.CoversFrom.Equal(end) || !a.CoversTo.Equal(want) {
        t.Errorf("got %+v", a)
    }
}

func TestDecideSettle_ATrialIsCancelledAndThePaidPlanStartsNow(t *testing.T) {
    trial := ppRow(TierPremium, SourceTrial, ppAt(3))
    a := DecideSettle(srBuy(TierBasic, 6), trial, ppNow)
    want := NextExpiryMonths(ppNow, time.Time{}, 6)
    if a.Do != SettleCreate || !a.CancelTrial || a.ExpireLapsed || !a.NewExpiry.Equal(want) || !a.CoversFrom.Equal(ppNow) {
        t.Errorf("got %+v", a)
    }
}

func TestDecideSettle_ADifferentTierWhileAnotherIsActiveGoesToReview(t *testing.T) {
    a := DecideSettle(srBuy(TierFeatured, 1), ppRow(TierPremium, SourcePaid, ppAt(30)), ppNow)
    srWantReview(t, a)
    if a.ReviewReason != "paid featured while premium is active" {
        t.Errorf("reason %q", a.ReviewReason)
    }
}

func TestDecideSettle_AnUnknownLengthGoesToReview(t *testing.T) {
    srWantReview(t, DecideSettle(srBuy(TierPremium, 5), nil, ppNow))
}

func TestDecideSettle_AnUpgradeKeepsTheEndDateAndTheStartItWasPricedAt(t *testing.T) {
    end := ppAt(60)
    in := srUp(TierPremium, TierFeatured, end)
    a := DecideSettle(in, ppRow(TierPremium, SourcePaid, end), ppNow)
    if a.Do != SettleUpgrade || !a.CoversFrom.Equal(in.CoversFrom) || !a.CoversTo.Equal(end) || a.CancelTrial || a.ExpireLapsed {
        t.Errorf("got %+v", a)
    }
}

func TestDecideSettle_AnUpgradeWithoutAStartUsesNow(t *testing.T) {
    end := ppAt(60)
    in := srUp(TierPremium, TierFeatured, end)
    in.CoversFrom = time.Time{}
    a := DecideSettle(in, ppRow(TierPremium, SourcePaid, end), ppNow)
    if a.Do != SettleUpgrade || !a.CoversFrom.Equal(ppNow) {
        t.Errorf("got %+v", a)
    }
}

func TestDecideSettle_AnUpgradeToleratesDatabaseRounding(t *testing.T) {
    end := ppAt(60)
    a := DecideSettle(srUp(TierPremium, TierFeatured, end), ppRow(TierPremium, SourcePaid, end.Add(400*time.Millisecond)), ppNow)
    if a.Do != SettleUpgrade {
        t.Errorf("a sub-second difference must not block the upgrade: %+v", a)
    }
}

func TestDecideSettle_AnUpgradeNeedsTheTierItStartedFrom(t *testing.T) {
    end := ppAt(60)
    srWantReview(t, DecideSettle(srUp(TierPremium, TierFeatured, end), ppRow(TierFeatured, SourcePaid, end), ppNow))
    srWantReview(t, DecideSettle(srUp(TierBasic, TierFeatured, end), ppRow(TierPremium, SourcePaid, end), ppNow))
}

func TestDecideSettle_AnUpgradeNeedsTheSameEndDate(t *testing.T) {
    end := ppAt(60)
    srWantReview(t, DecideSettle(srUp(TierPremium, TierFeatured, end), ppRow(TierPremium, SourcePaid, end.Add(24*time.Hour)), ppNow))
}

func TestDecideSettle_AnUpgradeNeedsARunningPaidPlan(t *testing.T) {
    end := ppAt(60)
    in := srUp(TierPremium, TierFeatured, end)
    srWantReview(t, DecideSettle(in, nil, ppNow))
    srWantReview(t, DecideSettle(in, ppRow(TierPremium, SourcePaid, ppNow.Add(-time.Hour)), ppNow))
    srWantReview(t, DecideSettle(in, ppRow(TierPremium, SourceTrial, end), ppNow))
}