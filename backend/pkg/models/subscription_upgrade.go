// backend/pkg/models/subscription_upgrade.go

package models

import (
    "errors"
    "time"
)

// MinUpgradeChargeKobo is the smallest upgrade payment: N100.
const MinUpgradeChargeKobo int64 = 10_000

var (
    ErrNotAnUpgrade        = errors.New("a plan can only be changed to a higher one")
    ErrNothingToUpgrade    = errors.New("there is no time left on this plan to upgrade")
    ErrNoPaymentHistory    = errors.New("no applied payment covers the time left on this plan")
    ErrUpgradePriceInvalid = errors.New("the upgrade price could not be worked out")
)

// PaymentSlice is one applied payment of the plan being upgraded and the stretch of time it pays for. A purchase pays for a plan
// length (PeriodMonths); an upgrade payment pays the difference between two tiers for the time that was left when it was made.
type PaymentSlice struct {
    AmountKobo   int64
    PeriodMonths int
    From, To     time.Time
    IsUpgrade    bool
}

// UpgradeQuote is what moving up to a higher tier costs today, with the working shown.
type UpgradeQuote struct {
    FromTier      SubscriptionTier `json:"fromTier"`
    ToTier        SubscriptionTier `json:"toTier"`
    AmountKobo    int64            `json:"amountKobo"`
    CreditKobo    int64            `json:"creditKobo"`
    NewValueKobo  int64            `json:"newValueKobo"`
    RemainingDays int              `json:"remainingDays"`
    ExpiresAt     time.Time        `json:"expiresAt"`
}

// QuoteUpgrade works out the price of moving from one tier to a higher one while a plan is running. The end date does not change.
// The vendor pays for the time that is left at the new tier's price for the plan length they bought, minus the unused value of
// everything already paid for that time, rounded to whole naira with a minimum of MinUpgradeChargeKobo. A downgrade, or a move to
// the same tier, is refused: it can happen when the current plan ends.
//
// Every slice is counted only for the part of it that lies between now and expiresAt, so early renewals and earlier upgrades are
// handled exactly. Purchases are re-priced at the new tier; upgrade payments only contribute credit.
func QuoteUpgrade(from, to SubscriptionTier, slices []PaymentSlice, expiresAt, now time.Time) (UpgradeQuote, error) {
    if _, purchasable := PriceKobo(to); !purchasable || to.Rank() <= from.Rank() {
        return UpgradeQuote{}, ErrNotAnUpgrade
    }
    if !expiresAt.After(now) {
        return UpgradeQuote{}, ErrNothingToUpgrade
    }

    var credit, newValue int64
    counted := 0
    for _, s := range slices {
        length := int64(s.To.Sub(s.From) / time.Second)
        lo, hi := s.From, s.To
        if lo.Before(now) {
            lo = now
        }
        if hi.After(expiresAt) {
            hi = expiresAt
        }
        overlap := int64(hi.Sub(lo) / time.Second)
        if length <= 0 || overlap <= 0 {
            continue
        }
        counted++
        credit += roundDivKobo(s.AmountKobo*overlap, length)
        if s.IsUpgrade {
            continue
        }
        price, ok := PriceForPeriodKobo(to, s.PeriodMonths)
        if !ok {
            return UpgradeQuote{}, ErrUpgradePriceInvalid
        }
        newValue += roundDivKobo(price*overlap, length)
    }
    if counted == 0 {
        return UpgradeQuote{}, ErrNoPaymentHistory
    }
    if newValue-credit <= 0 {
        return UpgradeQuote{}, ErrUpgradePriceInvalid
    }

    amount := roundDivKobo(newValue-credit, 100) * 100
    if amount < MinUpgradeChargeKobo {
        amount = MinUpgradeChargeKobo
    }
    left := expiresAt.Sub(now)
    days := int(left / (24 * time.Hour))
    if left%(24*time.Hour) != 0 {
        days++
    }
    return UpgradeQuote{
        FromTier:      from,
        ToTier:        to,
        AmountKobo:    amount,
        CreditKobo:    credit,
        NewValueKobo:  newValue,
        RemainingDays: days,
        ExpiresAt:     expiresAt,
    }, nil
}