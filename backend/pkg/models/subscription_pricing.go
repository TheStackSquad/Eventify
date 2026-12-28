// backend/pkg/models/subscription_pricing.go

package models

import "math"

// The plan lengths a vendor can buy, in months.
const (
    PeriodMonthly  = 1
    PeriodHalfYear = 6
    PeriodYear     = 12
)

// BillingPeriods lists the plan lengths, shortest first.
func BillingPeriods() []int { return []int{PeriodMonthly, PeriodHalfYear, PeriodYear} }

// ValidPeriod reports whether months is a plan length that can be bought.
func ValidPeriod(months int) bool {
    for _, p := range BillingPeriods() {
        if p == months {
            return true
        }
    }
    return false
}

// periodPriceKobo is the one authoritative price of every paid tier for every plan length, in kobo, VAT included. What Paystack is
// charged, what the pricing page shows and what an upgrade is worked out from all derive from here.
var periodPriceKobo = map[SubscriptionTier]map[int]int64{
    TierBasic:    {PeriodMonthly: 350_000, PeriodHalfYear: 1_900_000, PeriodYear: 3_350_000},
    TierPremium:  {PeriodMonthly: 1_000_000, PeriodHalfYear: 5_400_000, PeriodYear: 9_500_000},
    TierFeatured: {PeriodMonthly: 2_500_000, PeriodHalfYear: 13_200_000, PeriodYear: 22_500_000},
}

// PriceForPeriodKobo returns the price of a paid tier for a plan length. ok is false for the free tier, an unknown tier and a plan
// length that is not sold.
func PriceForPeriodKobo(tier SubscriptionTier, months int) (kobo int64, ok bool) {
    byPeriod, found := periodPriceKobo[tier]
    if !found {
        return 0, false
    }
    kobo, ok = byPeriod[months]
    return kobo, ok
}

// tierDisplay is how a tier is named in the product. The database and the API keep the tier keys (basic, premium, featured).
type tierDisplay struct{ Name, Tagline string }

var tierDisplays = map[SubscriptionTier]tierDisplay{
    TierBasic:    {Name: "Opener", Tagline: "Get on the bill."},
    TierPremium:  {Name: "Main Stage", Tagline: "Get seen by the whole crowd."},
    TierFeatured: {Name: "Headliner", Tagline: "Own the night."},
}

func tierDisplayFor(t SubscriptionTier) tierDisplay {
    if d, ok := tierDisplays[t]; ok {
        return d
    }
    return tierDisplay{Name: string(t)}
}

// PlanPeriod is one plan length of a tier with what it costs and what it saves compared with paying month by month.
type PlanPeriod struct {
    Months                int     `json:"months"`
    PriceKobo             int64   `json:"priceKobo"`
    MonthlyEquivalentKobo int64   `json:"monthlyEquivalentKobo"`
    ListPriceKobo         int64   `json:"listPriceKobo"`
    SavingsKobo           int64   `json:"savingsKobo"`
    SavingsPercent        float64 `json:"savingsPercent"`
    SavingsMonths         float64 `json:"savingsMonths"`
}

// PlanPeriodsFor lists every plan length of a paid tier, shortest first. All figures are worked out here so no client does its own
// arithmetic.
func PlanPeriodsFor(tier SubscriptionTier) []PlanPeriod {
    monthly, ok := PriceForPeriodKobo(tier, PeriodMonthly)
    if !ok {
        return nil
    }
    out := make([]PlanPeriod, 0, len(BillingPeriods()))
    for _, months := range BillingPeriods() {
        price, found := PriceForPeriodKobo(tier, months)
        if !found {
            continue
        }
        list := monthly * int64(months)
        savings := list - price
        if savings < 0 {
            savings = 0
        }
        p := PlanPeriod{
            Months:                months,
            PriceKobo:             price,
            MonthlyEquivalentKobo: roundDivKobo(price, int64(months)),
            ListPriceKobo:         list,
            SavingsKobo:           savings,
        }
        if list > 0 {
            p.SavingsPercent = roundOneDecimal(float64(savings) * 100 / float64(list))
        }
        p.SavingsMonths = roundOneDecimal(float64(savings) / float64(monthly))
        out = append(out, p)
    }
    return out
}

// roundDivKobo divides a by b and rounds to the nearest whole number, halves up. a must not be negative and b must be positive.
func roundDivKobo(a, b int64) int64 {
    if b <= 0 {
        return 0
    }
    return (2*a + b) / (2 * b)
}

func roundOneDecimal(x float64) float64 { return math.Round(x*10) / 10 }