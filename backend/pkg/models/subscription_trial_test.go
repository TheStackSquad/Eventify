// backend/pkg/models/subscription_trial_test.go

package models

import (
    "testing"
    "time"
)

var trBase = time.Date(2027, time.March, 1, 10, 0, 0, 0, time.UTC)

func TestTrial_IsAWeekOfMainStage(t *testing.T) {
    if TrialDays != 7 {
        t.Errorf("TrialDays is %d, want 7", TrialDays)
    }
    if TrialTier != TierPremium {
        t.Errorf("TrialTier is %s, want premium (Main Stage)", TrialTier)
    }
    if got, want := TrialEndsAt(trBase), trBase.AddDate(0, 0, 7); !got.Equal(want) {
        t.Errorf("TrialEndsAt %s, want %s", got, want)
    }
    if loc := TrialEndsAt(trBase.In(time.FixedZone("WAT", 3600))).Location(); loc != time.UTC {
        t.Errorf("TrialEndsAt must answer in UTC, got %s", loc)
    }
}

func TestTrial_CountdownSplitsTheTimeLeftIntoDaysAndHours(t *testing.T) {
    end := trBase.AddDate(0, 0, 7)
    cases := []struct {
        name  string
        left  time.Duration
        days  int
        hours int
        over  bool
    }{
        {"a full week", 7 * 24 * time.Hour, 7, 0, false},
        {"5 days 7 hours", 5*24*time.Hour + 7*time.Hour + 20*time.Minute, 5, 7, false},
        {"a day and 23 hours", 47*time.Hour + 59*time.Minute, 1, 23, false},
        {"under an hour", 59 * time.Minute, 0, 0, false},
        {"exactly over", 0, 0, 0, true},
        {"long over", -3 * time.Hour, 0, 0, true},
    }
    for _, c := range cases {
        t.Run(c.name, func(t *testing.T) {
            got := CountdownTo(end.Add(-c.left), end)
            if got.Days != c.days || got.Hours != c.hours || got.Over != c.over {
                t.Fatalf("got %+v, want days %d hours %d over %v", got, c.days, c.hours, c.over)
            }
        })
    }
}

func TestTrial_PhaseWarnsInTheLastTwoDays(t *testing.T) {
    end := trBase.AddDate(0, 0, 7)
    cases := []struct {
        name string
        left time.Duration
        want TrialPhase
    }{
        {"five days left", 5 * 24 * time.Hour, TrialRunning},
        {"just over two days", 48*time.Hour + time.Minute, TrialRunning},
        {"exactly two days", 48 * time.Hour, TrialEnding},
        {"a day left", 24 * time.Hour, TrialEnding},
        {"a minute left", time.Minute, TrialEnding},
        {"none left", 0, TrialEnded},
        {"long over", -time.Hour, TrialEnded},
    }
    for _, c := range cases {
        t.Run(c.name, func(t *testing.T) {
            if got := TrialPhaseAt(end.Add(-c.left), end); got != c.want {
                t.Fatalf("got %s, want %s", got, c.want)
            }
        })
    }
}

// These strings are what the database check constraints allow.
func TestTrial_StoredValuesMatchTheDatabaseConstraints(t *testing.T) {
    if SourcePaid != "paid" || SourceTrial != "trial" {
        t.Errorf("source values are %q and %q", SourcePaid, SourceTrial)
    }
    if PaymentPurchase != "purchase" || PaymentUpgrade != "upgrade" {
        t.Errorf("payment kinds are %q and %q", PaymentPurchase, PaymentUpgrade)
    }
}