// backend/pkg/models/subscription_purchase.go

package models

import (
    "errors"
    "time"
)

var (
    ErrTierNotPurchasable  = errors.New("that plan cannot be bought")
    ErrInvalidPlanLength   = errors.New("that plan length is not sold")
    ErrDowngradeNotAllowed = errors.New("a plan can be lowered only when the current one ends")
)

// ActiveSub is what the purchase rules need to know about the vendor's active subscription row.
type ActiveSub struct {
    Tier         SubscriptionTier
    Source       string // SourcePaid or SourceTrial
    StartsAt     time.Time
    ExpiresAt    time.Time
    PeriodMonths int   // the plan length of the latest purchase; 0 (a row from before plan lengths existed) counts as monthly
    PriceKobo    int64 // the latest payment, used only when a row has no ledger history
}

// IsLive reports whether the plan still runs at now. A row past its end date counts as no plan, as settlement treats it.
func (a *ActiveSub) IsLive(now time.Time) bool { return a != nil && a.ExpiresAt.After(now) }

func (a *ActiveSub) runningMonths() int {
    if a != nil && ValidPeriod(a.PeriodMonths) {
        return a.PeriodMonths
    }
    return PeriodMonthly
}

type PurchaseKind string

const (
    PurchaseNew     PurchaseKind = "new"
    PurchaseRenew   PurchaseKind = "renew"
    PurchaseUpgrade PurchaseKind = "upgrade"
)

// PurchasePlan is what buying a plan means for this vendor right now: what it costs, what time it pays for and how it starts.
// The quote, the checkout and the ledger row all come from here, so a page can never show a price the server will not charge.
type PurchasePlan struct {
    Kind          PurchaseKind     `json:"kind"`
    Tier          SubscriptionTier `json:"tier"`
    PeriodMonths  int              `json:"periodMonths"`
    AmountKobo    int64            `json:"amountKobo"`
    CoversFrom    time.Time        `json:"coversFrom"`
    CoversTo      time.Time        `json:"coversTo"` // the end date after this payment
    ConvertsTrial bool             `json:"convertsTrial"`
    FromTier      SubscriptionTier `json:"fromTier,omitempty"` // upgrades only
    Upgrade       *UpgradeQuote    `json:"upgrade,omitempty"`  // upgrades only: the working
}

// PlanPurchase applies the buying rules:
//   - nothing running, or a plan past its end date: a new plan starting now;
//   - the Backstage Pass running: any purchase ends it and starts the paid plan now, so no free days stack;
//   - the same paid tier: a renewal from the current end date;
//   - a higher paid tier: an upgrade at the quoted price, end date and plan length unchanged (the requested length is ignored);
//   - a lower paid tier: refused until the current plan ends.
//
// slices are the applied payments of the running plan; with none, the row itself stands in for them.
func PlanPurchase(tier SubscriptionTier, months int, active *ActiveSub, slices []PaymentSlice, now time.Time) (PurchasePlan, error) {
    if _, ok := PriceKobo(tier); !ok {
        return PurchasePlan{}, ErrTierNotPurchasable
    }
    switch {
    case !active.IsLive(now):
        return purchaseNew(tier, months, now, false)
    case active.Source == SourceTrial:
        return purchaseNew(tier, months, now, true)
    case tier == active.Tier:
        return purchaseRenew(tier, months, active, now)
    case tier.Rank() > active.Tier.Rank():
        return purchaseUpgrade(tier, active, slices, now)
    }
    return PurchasePlan{}, ErrDowngradeNotAllowed
}

func purchaseNew(tier SubscriptionTier, months int, now time.Time, convertsTrial bool) (PurchasePlan, error) {
    price, ok := PriceForPeriodKobo(tier, months)
    if !ok {
        return PurchasePlan{}, ErrInvalidPlanLength
    }
    return PurchasePlan{
        Kind: PurchaseNew, Tier: tier, PeriodMonths: months, AmountKobo: price,
        CoversFrom: now, CoversTo: NextExpiryMonths(now, time.Time{}, months), ConvertsTrial: convertsTrial,
    }, nil
}

func purchaseRenew(tier SubscriptionTier, months int, active *ActiveSub, now time.Time) (PurchasePlan, error) {
    price, ok := PriceForPeriodKobo(tier, months)
    if !ok {
        return PurchasePlan{}, ErrInvalidPlanLength
    }
    return PurchasePlan{
        Kind: PurchaseRenew, Tier: tier, PeriodMonths: months, AmountKobo: price,
        CoversFrom: active.ExpiresAt, CoversTo: NextExpiryMonths(now, active.ExpiresAt, months),
    }, nil
}

func purchaseUpgrade(tier SubscriptionTier, active *ActiveSub, slices []PaymentSlice, now time.Time) (PurchasePlan, error) {
    running := active.runningMonths()
    if len(slices) == 0 {
        slices = []PaymentSlice{{AmountKobo: active.PriceKobo, PeriodMonths: running, From: active.StartsAt, To: active.ExpiresAt}}
    }
    quote, err := QuoteUpgrade(active.Tier, tier, slices, active.ExpiresAt, now)
    if err != nil {
        return PurchasePlan{}, err
    }
    return PurchasePlan{
        Kind: PurchaseUpgrade, Tier: tier, PeriodMonths: running, AmountKobo: quote.AmountKobo,
        CoversFrom: now, CoversTo: active.ExpiresAt, FromTier: active.Tier, Upgrade: &quote,
    }, nil
}