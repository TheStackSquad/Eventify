// backend/pkg/models/subscription_settle_rules.go

package models

import (
    "fmt"
    "time"
)

// PaidIntent is what the ledger recorded when the payment was started.
type PaidIntent struct {
    Kind         PaymentKind
    Tier         SubscriptionTier
    FromTier     SubscriptionTier // upgrades: the tier the price was worked out from
    PeriodMonths int
    CoversFrom   time.Time // upgrades: when the price was worked out
    CoversTo     time.Time // upgrades: the end date the price was worked out for
}

type SettleDo string

const (
    SettleCreate  SettleDo = "create"  // a new row for this plan
    SettleRenew   SettleDo = "renew"   // extend the running row
    SettleUpgrade SettleDo = "upgrade" // raise the running row's tier, end date unchanged
    SettleReview  SettleDo = "review"  // the money is taken but the world changed: hold it for a person
)

// SettleAction says what the database must do when a verified payment arrives.
type SettleAction struct {
    Do           SettleDo
    ExpireLapsed bool      // the running row is past its end: mark it expired first
    CancelTrial  bool      // the running row is the Backstage Pass: end it first
    NewExpiry    time.Time // create and renew: the end date after this payment
    CoversFrom   time.Time
    CoversTo     time.Time
    ReviewReason string
}

// endDateTolerance absorbs the database storing times to the microsecond.
const endDateTolerance = time.Second

func review(format string, args ...interface{}) SettleAction {
    return SettleAction{Do: SettleReview, ReviewReason: fmt.Sprintf(format, args...)}
}

// DecideSettle compares what was priced with what is running now. When they still match it says how to apply the payment; when
// they do not (a race, a second payment, a changed end date) it says to hold the payment for review, because the money is already
// taken and must neither be dropped nor applied to the wrong plan.
func DecideSettle(in PaidIntent, active *ActiveSub, now time.Time) SettleAction {
    if in.Kind == PaymentUpgrade {
        return decideUpgrade(in, active, now)
    }
    if !ValidPeriod(in.PeriodMonths) {
        return review("unknown plan length %d", in.PeriodMonths)
    }
    switch {
    case !active.IsLive(now):
        expiry := NextExpiryMonths(now, time.Time{}, in.PeriodMonths)
        return SettleAction{Do: SettleCreate, ExpireLapsed: active != nil, NewExpiry: expiry, CoversFrom: now, CoversTo: expiry}
    case active.Source == SourceTrial:
        expiry := NextExpiryMonths(now, time.Time{}, in.PeriodMonths)
        return SettleAction{Do: SettleCreate, CancelTrial: true, NewExpiry: expiry, CoversFrom: now, CoversTo: expiry}
    case active.Tier == in.Tier:
        expiry := NextExpiryMonths(now, active.ExpiresAt, in.PeriodMonths)
        return SettleAction{Do: SettleRenew, NewExpiry: expiry, CoversFrom: active.ExpiresAt, CoversTo: expiry}
    }
    return review("paid %s while %s is active", in.Tier, active.Tier)
}

func decideUpgrade(in PaidIntent, active *ActiveSub, now time.Time) SettleAction {
    switch {
    case !active.IsLive(now):
        return review("upgrade to %s paid but no plan is running", in.Tier)
    case active.Source == SourceTrial:
        return review("upgrade to %s paid while only the Backstage Pass is running", in.Tier)
    case active.Tier != in.FromTier:
        return review("upgrade from %s to %s paid while %s is active", in.FromTier, in.Tier, active.Tier)
    }
    diff := active.ExpiresAt.Sub(in.CoversTo)
    if diff < 0 {
        diff = -diff
    }
    if diff > endDateTolerance {
        return review("the end date changed since the upgrade to %s was priced", in.Tier)
    }
    from := in.CoversFrom
    if from.IsZero() {
        from = now
    }
    return SettleAction{Do: SettleUpgrade, CoversFrom: from, CoversTo: active.ExpiresAt}
}