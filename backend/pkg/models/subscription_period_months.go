// backend/pkg/models/subscription_period_months.go

package models

import "time"

// NextExpiryMonths returns the expiry after a paid plan of the given length in months (a length below 1 counts as one month). A renewal
// while the plan is still active extends from the current expiry; otherwise the plan starts now. Like NextExpiry, the day is
// clamped to the last day of the target month instead of overflowing into the next.
func NextExpiryMonths(now, currentExpiry time.Time, months int) time.Time {
    if months < 1 {
        months = 1
    }
    start := now
    if currentExpiry.After(now) {
        start = currentExpiry
    }
    return addMonthsClamped(start, months)
}

func addMonthsClamped(t time.Time, months int) time.Time {
    y, m, d := t.Date()
    target := m + time.Month(months)
    lastDay := time.Date(y, target+1, 1, 0, 0, 0, 0, t.Location()).AddDate(0, 0, -1).Day()
    if d > lastDay {
        d = lastDay
    }
    return time.Date(y, target, d, t.Hour(), t.Minute(), t.Second(), t.Nanosecond(), t.Location())
}