// backend/pkg/services/email/reset_templates.go

package email

import (
    "errors"
    "fmt"
    "strings"
    "time"

    "github.com/eventify/backend/pkg/utils"
)

// Template names for the password reset flow.
const (
    TplPasswordReset   = "PASSWORD_RESET"
    TplPasswordChanged = "PASSWORD_CHANGED"
)

// ResetPayload is the data of a PASSWORD_RESET email. The token is removed from the outbox row by a database trigger once the email is sent.
type ResetPayload struct {
    UserName string `json:"user_name"`
    Token    string `json:"token"`
    Minutes  int    `json:"expires_in_minutes"`
}

// ChangedPayload is the data of a PASSWORD_CHANGED email.
type ChangedPayload struct {
    UserName  string `json:"user_name"`
    ChangedAt string `json:"changed_at"` // RFC 3339, UTC
}

func greetingName(n string) string {
    if strings.TrimSpace(n) == "" {
        return "there"
    }
    return n
}

// renderResetBody builds the email text. The token is in the URL fragment (#token=...), which browsers never send to a server, so it cannot reach a log or a referrer (F410).
func renderResetBody(p ResetPayload) (string, error) {
    if p.Token == "" {
        return "", permanentError{errors.New("the reset token is no longer in the payload")}
    }
    base, _ := utils.FrontendBaseURL()
    if base == "" {
        return "", permanentError{errors.New("FRONTEND_BASE_URL is not set: a reset link cannot be built")}
    }
    mins := p.Minutes
    if mins <= 0 {
        mins = 15
    }
    link := strings.TrimRight(base, "/") + "/reset-password#token=" + p.Token
    return fmt.Sprintf("Hello %s,\n\nWe received a request to reset the password of your Eventify account.\n\nReset your password: %s\n\nThis link works once and expires in %d minutes. If you did not ask for it, ignore this email: your password stays as it is.\n\nThe Eventify Team\n",
        greetingName(p.UserName), link, mins), nil
}

func renderChangedBody(p ChangedPayload) string {
    when := "just now"
    if t, err := time.Parse(time.RFC3339, p.ChangedAt); err == nil {
        when = t.In(lagos).Format("Jan 2, 2006 at 3:04PM") + " (Lagos)"
    }
    help := siteLink("If this was not you, reset your password now", "/forgot-password")
    return fmt.Sprintf("Hello %s,\n\nThe password of your Eventify account was changed on %s.\n\nIf this was you, nothing more is needed.\n%s\nThe Eventify Team\n", greetingName(p.UserName), when, help)
}
