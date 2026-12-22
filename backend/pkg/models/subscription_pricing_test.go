// backend/pkg/models/subscription_pricing_test.go

package models

import "testing"

func TestPricing_PeriodPricesMatchTheAgreedTable(t *testing.T) {
    want := map[SubscriptionTier]map[int]int64{
        TierBasic:    {1: 350_000, 6: 1_900_000, 12: 3_350_000},
        TierPremium:  {1: 1_000_000, 6: 5_400_000, 12: 9_500_000},
        TierFeatured: {1: 2_500_000, 6: 13_200_000, 12: 22_500_000},
    }
    for tier, periods := range want {
        for months, kobo := range periods {
            got, ok := PriceForPeriodKobo(tier, months)
            if !ok || got != kobo {
                t.Errorf("%s for %d month(s): got %d (ok=%v), want %d", tier, months, got, ok, kobo)
            }
        }
    }
}

func TestPricing_MonthlyPriceHasASingleSource(t *testing.T) {
    for _, tier := range PaidTiers() {
        monthly, ok := PriceKobo(tier)
        fromTable, inTable := PriceForPeriodKobo(tier, 1)
        if !ok || !inTable || monthly != fromTable {
            t.Errorf("%s: PriceKobo %d and the period table %d must agree", tier, monthly, fromTable)
        }
    }
}

func TestPricing_OnlyKnownPlansAndPeriodsHavePrices(t *testing.T) {
    cases := []struct {
        tier   SubscriptionTier
        months int
    }{
        {TierFree, 1}, {"gold", 1}, {TierBasic, 0}, {TierBasic, 2}, {TierBasic, 3}, {TierBasic, 24}, {TierBasic, -6},
    }
    for _, c := range cases {
        if _, ok := PriceForPeriodKobo(c.tier, c.months); ok {
            t.Errorf("%q for %d month(s) must not have a price", c.tier, c.months)
        }
    }
    for _, months := range []int{1, 6, 12} {
        if !ValidPeriod(months) {
            t.Errorf("%d months must be a valid plan length", months)
        }
    }
    for _, months := range []int{0, -1, 2, 3, 5, 7, 11, 13, 24} {
        if ValidPeriod(months) {
            t.Errorf("%d months must not be a valid plan length", months)
        }
    }
}

func TestPricing_ThePricesRiseWithTheTier(t *testing.T) {
    for _, months := range BillingPeriods() {
        var previous int64
        for _, tier := range PaidTiers() {
            price, _ := PriceForPeriodKobo(tier, months)
            if price <= previous {
                t.Errorf("%d months: %s costs %d, which is not more than the tier below (%d)", months, tier, price, previous)
            }
            previous = price
        }
    }
}

func TestPricing_LongerPlansCostLessPerMonth(t *testing.T) {
    for _, tier := range PaidTiers() {
        periods := PlanPeriodsFor(tier)
        for i := 1; i < len(periods); i++ {
            if periods[i].MonthlyEquivalentKobo >= periods[i-1].MonthlyEquivalentKobo {
                t.Errorf("%s: %d months costs %d a month, not less than %d months at %d",
                    tier, periods[i].Months, periods[i].MonthlyEquivalentKobo, periods[i-1].Months, periods[i-1].MonthlyEquivalentKobo)
            }
        }
    }
}

func TestPricing_DiscountsStayInsideTheAgreedBands(t *testing.T) {
    for _, tier := range PaidTiers() {
        for _, p := range PlanPeriodsFor(tier) {
            switch p.Months {
            case 1:
                if p.SavingsKobo != 0 {
                    t.Errorf("%s monthly must not be discounted, saves %d", tier, p.SavingsKobo)
                }
            case 6:
                if p.SavingsPercent < 8 || p.SavingsPercent > 12 {
                    t.Errorf("%s 6 months saves %.1f%%, outside the 8 to 12 band", tier, p.SavingsPercent)
                }
            case 12:
                if p.SavingsPercent < 17 || p.SavingsPercent > 25 {
                    t.Errorf("%s 12 months saves %.1f%%, outside the 17 to 25 band", tier, p.SavingsPercent)
                }
            }
        }
    }
}

func TestPricing_SavingsFollowTheTable(t *testing.T) {
    rows := []struct {
        tier       SubscriptionTier
        months     int
        list       int64
        savings    int64
        percent    float64
        freeMonths float64
        monthlyEq  int64
    }{
        {TierBasic, 6, 2_100_000, 200_000, 9.5, 0.6, 316_667},
        {TierBasic, 12, 4_200_000, 850_000, 20.2, 2.4, 279_167},
        {TierPremium, 6, 6_000_000, 600_000, 10.0, 0.6, 900_000},
        {TierPremium, 12, 12_000_000, 2_500_000, 20.8, 2.5, 791_667},
        {TierFeatured, 6, 15_000_000, 1_800_000, 12.0, 0.7, 2_200_000},
        {TierFeatured, 12, 30_000_000, 7_500_000, 25.0, 3.0, 1_875_000},
    }
    for _, r := range rows {
        var found *PlanPeriod
        periods := PlanPeriodsFor(r.tier)
        for i := range periods {
            if periods[i].Months == r.months {
                found = &periods[i]
            }
        }
        if found == nil {
            t.Fatalf("%s has no %d month plan", r.tier, r.months)
        }
        if found.ListPriceKobo != r.list || found.SavingsKobo != r.savings || found.SavingsPercent != r.percent ||
            found.SavingsMonths != r.freeMonths || found.MonthlyEquivalentKobo != r.monthlyEq {
            t.Errorf("%s %d months: got %+v", r.tier, r.months, *found)
        }
    }
}

func TestPricing_PlansListEveryPeriodWithDisplayNames(t *testing.T) {
    plans := GetPlans()
    if len(plans) != 3 {
        t.Fatalf("got %d plans, want 3", len(plans))
    }
    names := map[SubscriptionTier]string{TierBasic: "Opener", TierPremium: "Main Stage", TierFeatured: "Headliner"}
    for i, plan := range plans {
        if plan.Tier != PaidTiers()[i] {
            t.Errorf("plan %d is %s, want %s", i, plan.Tier, PaidTiers()[i])
        }
        if plan.DisplayName != names[plan.Tier] {
            t.Errorf("%s display name is %q, want %q", plan.Tier, plan.DisplayName, names[plan.Tier])
        }
        if plan.Tagline == "" {
            t.Errorf("%s has no tagline", plan.Tier)
        }
        monthly, _ := PriceKobo(plan.Tier)
        if plan.PriceKobo != monthly {
            t.Errorf("%s PriceKobo %d must stay the monthly price %d", plan.Tier, plan.PriceKobo, monthly)
        }
        if len(plan.Periods) != 3 {
            t.Fatalf("%s lists %d periods, want 3", plan.Tier, len(plan.Periods))
        }
        for j, months := range BillingPeriods() {
            if plan.Periods[j].Months != months {
                t.Errorf("%s period %d is %d months, want %d", plan.Tier, j, plan.Periods[j].Months, months)
            }
        }
    }
}