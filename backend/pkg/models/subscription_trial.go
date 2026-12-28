// backend/pkg/models/subscription_trial.go

package models

import "time"

// How a subscription row came to exist. These are the values the database check constraint allows.
const (
    SourcePaid  = "paid"
    SourceTrial = "trial"
)

// PaymentKind says what a ledger payment pays for: a plan (new or renewed), or the difference when moving up to a higher tier.
type PaymentKind string

const (
    PaymentPurchase PaymentKind = "purchase"
    PaymentUpgrade  PaymentKind = "upgrade"
)

// The Backstage Pass: every new vendor gets a week of Main Stage perks, once.
const (
    TrialDays = 7
    TrialTier = TierPremium
)

// TrialEndsAt is when a pass that starts at start ends, in UTC.
func TrialEndsAt(start time.Time) time.Time {
    return start.UTC().Add(TrialDays * 24 * time.Hour)
}

// TrialPhase tells the app which message to show.
type TrialPhase string

const (
    TrialRunning TrialPhase = "running"
    TrialEnding  TrialPhase = "ending" // the last 48 hours
    TrialEnded   TrialPhase = "ended"
)

const trialEndingWindow = 48 * time.Hour

func TrialPhaseAt(now, end time.Time) TrialPhase {
    left := end.Sub(now)
    switch {
    case left <= 0:
        return TrialEnded
    case left <= trialEndingWindow:
        return TrialEnding
    }
    return TrialRunning
}

// TrialCountdown is the time left as whole days and hours, rounded down ("5 days 7 hrs left").
type TrialCountdown struct {
    Days  int  `json:"days"`
    Hours int  `json:"hours"`
    Over  bool `json:"over"`
}

func CountdownTo(now, end time.Time) TrialCountdown {
    left := end.Sub(now)
    if left <= 0 {
        return TrialCountdown{Over: true}
    }
    return TrialCountdown{Days: int(left / (24 * time.Hour)), Hours: int(left % (24 * time.Hour) / time.Hour)}
}