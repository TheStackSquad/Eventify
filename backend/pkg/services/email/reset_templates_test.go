// backend/pkg/services/email/reset_templates_test.go

package email

import (
    "errors"
    "strings"
    "testing"
)

func TestRenderResetBody(t *testing.T) {
    t.Setenv("FRONTEND_BASE_URL", "https://app.example.test/")
    t.Setenv("FRONTEND_URL", "")
    tok := strings.Repeat("a", 64)
    body, err := renderResetBody(ResetPayload{UserName: "Ada", Token: tok, Minutes: 15})
    if err != nil {
        t.Fatal(err)
    }
    if !strings.Contains(body, "https://app.example.test/reset-password#token="+tok) {
        t.Errorf("the link must carry the token in the URL fragment:\n%s", body)
    }
    if strings.Contains(body, "?token=") {
        t.Error("the token must never be in a query string")
    }
    if !strings.Contains(body, "Hello Ada") || !strings.Contains(body, "15 minutes") {
        t.Errorf("name and lifetime are missing:\n%s", body)
    }
}

func TestRenderResetBodyNeedsASiteAndAToken(t *testing.T) {
    t.Setenv("FRONTEND_BASE_URL", "")
    t.Setenv("FRONTEND_URL", "")
    var pe permanentError
    if _, err := renderResetBody(ResetPayload{Token: "abc"}); !errors.As(err, &pe) {
        t.Fatalf("a missing site address must be a permanent error, got %v", err)
    }
    t.Setenv("FRONTEND_BASE_URL", "https://app.example.test")
    if _, err := renderResetBody(ResetPayload{}); !errors.As(err, &pe) {
        t.Fatalf("a missing token must be a permanent error, got %v", err)
    }
}

func TestRenderChangedBody(t *testing.T) {
    t.Setenv("FRONTEND_BASE_URL", "https://app.example.test")
    t.Setenv("FRONTEND_URL", "")
    body := renderChangedBody(ChangedPayload{UserName: "Ada", ChangedAt: "2026-12-01T10:00:00Z"})
    for _, want := range []string{"Hello Ada", "Lagos", "https://app.example.test/forgot-password"} {
        if !strings.Contains(body, want) {
            t.Errorf("the body is missing %q:\n%s", want, body)
        }
    }
}
