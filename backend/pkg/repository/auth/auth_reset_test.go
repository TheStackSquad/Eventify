// backend/pkg/repository/auth/auth_reset_test.go

package auth

import (
    "encoding/base64"
    "fmt"
    "testing"

    "github.com/google/uuid"
)

func TestHashResetToken(t *testing.T) {
    a, b := HashResetToken("token-a"), HashResetToken("token-b")
    if len(a) != 64 {
        t.Fatalf("a SHA-256 in hex has 64 characters, got %d", len(a))
    }
    if a == "token-a" || a == b {
        t.Fatal("the hash must differ from the token and from the hash of another token")
    }
    if a != HashResetToken("token-a") {
        t.Fatal("the hash must be repeatable")
    }
}

func fakeJWT(payload string) string {
    enc := base64.RawURLEncoding
    return enc.EncodeToString([]byte(`{"alg":"RS256"}`)) + "." + enc.EncodeToString([]byte(payload)) + ".sig"
}

func TestTokenSubjectAndIssuedAt(t *testing.T) {
    id := uuid.New()
    got, iat, ok := tokenSubjectAndIssuedAt(fakeJWT(fmt.Sprintf(`{"user_id":"%s","iat":1796000000}`, id)))
    if !ok || got != id || iat != 1796000000 {
        t.Fatalf("a well-formed token must be read: ok=%v id=%v iat=%d", ok, got, iat)
    }
    for _, bad := range []string{"", "not-a-token", "a.b", fakeJWT("not json"), fakeJWT(`{"user_id":"x","iat":1}`), fakeJWT(fmt.Sprintf(`{"user_id":"%s"}`, id))} {
        if _, _, ok := tokenSubjectAndIssuedAt(bad); ok {
            t.Errorf("%q must not be accepted as a readable token", bad)
        }
    }
}
