// backend/pkg/models/subscription_period_months_test.go

package models

import (
    "testing"
    "time"
)

func pmDate(y int, m time.Month, d int) time.Time { return time.Date(y, m, d, 9, 30, 0, 0, time.UTC) }

func TestNextExpiryMonths_AddsCalendarMonthsAndClampsTheDay(t *testing.T) {
    cases := []struct {
        name   string
        start  time.Time
        months int
        want   time.Time
    }{
        {"1 month from Jan 31", pmDate(2027, time.January, 31), 1, pmDate(2027, time.February, 28)},
        {"6 months from Jan 31", pmDate(2027, time.January, 31), 6, pmDate(2027, time.July, 31)},
        {"12 months from Jan 31", pmDate(2027, time.January, 31), 12, pmDate(2028, time.January, 31)},
        {"6 months from Aug 31 into a leap February", pmDate(2027, time.August, 31), 6, pmDate(2028, time.February, 29)},
        {"12 months from a leap day", pmDate(2028, time.February, 29), 12, pmDate(2029, time.February, 28)},
        {"6 months across the new year", pmDate(2027, time.November, 15), 6, pmDate(2028, time.May, 15)},
    }
    for _, c := range cases {
        t.Run(c.name, func(t *testing.T) {
            if got := NextExpiryMonths(c.start, time.Time{}, c.months); !got.Equal(c.want) {
                t.Fatalf("got %s, want %s", got, c.want)
            }
        })
    }
}

func TestNextExpiryMonths_ARenewalWhileActiveExtendsFromTheCurrentExpiry(t *testing.T) {
    now, expiry := pmDate(2027, time.January, 10), pmDate(2027, time.March, 31)
    if got, want := NextExpiryMonths(now, expiry, 6), pmDate(2027, time.September, 30); !got.Equal(want) {
        t.Fatalf("got %s, want %s", got, want)
    }
}

func TestNextExpiryMonths_ALapsedPlanStartsFromNow(t *testing.T) {
    now, expiry := pmDate(2027, time.January, 10), pmDate(2027, time.January, 1)
    if got, want := NextExpiryMonths(now, expiry, 6), pmDate(2027, time.July, 10); !got.Equal(want) {
        t.Fatalf("got %s, want %s", got, want)
    }
}

func TestNextExpiryMonths_UnknownLengthsCountAsOneMonth(t *testing.T) {
    now, expiry := pmDate(2027, time.January, 10), pmDate(2027, time.March, 31)
    for _, months := range []int{0, -3} {
        if got, want := NextExpiryMonths(now, expiry, months), NextExpiry(now, expiry); !got.Equal(want) {
            t.Errorf("%d months: got %s, want %s", months, got, want)
        }
    }
}

func TestNextExpiryMonths_OneMonthAgreesWithNextExpiry(t *testing.T) {
    for _, now := range []time.Time{pmDate(2027, time.January, 31), pmDate(2028, time.January, 30), pmDate(2027, time.December, 31), pmDate(2027, time.May, 15)} {
        if got, want := NextExpiryMonths(now, time.Time{}, 1), NextExpiry(now, time.Time{}); !got.Equal(want) {
            t.Errorf("from %s: got %s, want %s", now, got, want)
        }
    }
}