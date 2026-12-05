// backend/pkg/repository/auth/auth_token_epoch.go

package auth

import (
    "context"
    "crypto/sha256"
    "encoding/base64"
    "encoding/hex"
    "encoding/json"
    "strings"

    "github.com/google/uuid"
)

// tokenSubjectAndIssuedAt reads the user id and the issue time out of a JWT without verifying it. That is safe here: AuthMiddleware
// has already verified the signature, and the result is only used to REFUSE a token, never to accept one.
func tokenSubjectAndIssuedAt(token string) (uuid.UUID, int64, bool) {
    parts := strings.Split(token, ".")
    if len(parts) != 3 {
        return uuid.Nil, 0, false
    }
    raw, err := base64.RawURLEncoding.DecodeString(parts[1])
    if err != nil {
        return uuid.Nil, 0, false
    }
    var claims struct {
        UserID   string  `json:"user_id"`
        IssuedAt float64 `json:"iat"`
    }
    if err := json.Unmarshal(raw, &claims); err != nil || claims.IssuedAt <= 0 {
        return uuid.Nil, 0, false
    }
    id, err := uuid.Parse(claims.UserID)
    if err != nil {
        return uuid.Nil, 0, false
    }
    return id, int64(claims.IssuedAt), true
}

// isRevokedByPasswordChange answers in one query whether a token is blacklisted OR was issued before the user's last password
// change (F407). handled is false when the token is not a readable JWT; the caller then falls back to the plain blacklist check.
// Issue times are whole seconds, so the comparison is made at second precision: a token issued in the same second as the
// change is accepted, which is what lets the user log in right after a reset.
func (r *PostgresAuthRepository) isRevokedByPasswordChange(ctx context.Context, token string) (revoked bool, handled bool, err error) {
    uid, iat, ok := tokenSubjectAndIssuedAt(token)
    if !ok {
        return false, false, nil
    }
    sum := sha256.Sum256([]byte(token))
    var out bool
    err = r.DB.GetContext(ctx, &out, `
        SELECT EXISTS (SELECT 1 FROM token_blacklist WHERE token_hash = $1)
            OR EXISTS (SELECT 1 FROM users WHERE id = $2 AND password_changed_at IS NOT NULL
                       AND to_timestamp($3::double precision) < date_trunc('second', password_changed_at))`,
        hex.EncodeToString(sum[:]), uid, iat)
    return out, true, err
}
