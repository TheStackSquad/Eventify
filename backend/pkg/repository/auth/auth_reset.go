// backend/pkg/repository/auth/auth_reset.go

package auth

import (
    "context"
    "crypto/sha256"
    "database/sql"
    "encoding/hex"
    "encoding/json"
    "errors"
    "fmt"
    "time"

    "github.com/google/uuid"
)

// ErrResetTokenInvalid means the reset token is unknown, expired or already used.
var ErrResetTokenInvalid = errors.New("invalid or expired reset token")

// resetEmailsPerHour limits how many reset emails one address receives per hour, so the form cannot flood a mailbox.
const resetEmailsPerHour = 3

// HashResetToken returns the SHA-256 of a reset token as lower-case hex. Only the hash is stored (F409): whoever can read the
// users table cannot use a stored value as a token. The token itself exists only in the email.
func HashResetToken(token string) string {
    sum := sha256.Sum256([]byte(token))
    return hex.EncodeToString(sum[:])
}

// savePasswordResetToken stores the hash of the token and queues the reset email in ONE transaction (F409, F411). The user row is
// locked, so concurrent requests for one address are counted one after the other and the throttle holds. A throttled request
// returns nil and stores nothing: the caller must not be able to tell it from a sent one.
func (r *PostgresAuthRepository) savePasswordResetToken(ctx context.Context, email, token string, expiry time.Time) error {
    tx, err := r.DB.BeginTxx(ctx, nil)
    if err != nil {
        return err
    }
    defer func() { _ = tx.Rollback() }()

    var u struct {
        ID    uuid.UUID `db:"id"`
        Name  string    `db:"name"`
        Email string    `db:"email"`
    }
    err = tx.GetContext(ctx, &u, `SELECT id, name, email FROM users WHERE lower(email) = lower($1) FOR UPDATE`, email)
    if errors.Is(err, sql.ErrNoRows) {
        return ErrUserNotFound
    }
    if err != nil {
        return err
    }

    var recent int
    err = tx.GetContext(ctx, &recent, `SELECT count(*) FROM email_outbox WHERE template_type = 'PASSWORD_RESET' AND lower(recipient_email) = lower($1) AND created_at > now() - interval '1 hour'`, u.Email)
    if err != nil {
        return err
    }
    if recent >= resetEmailsPerHour {
        return nil
    }

    hash := HashResetToken(token)
    if _, err = tx.ExecContext(ctx, `UPDATE users SET reset_token = $1, reset_token_expiry = $2, updated_at = now() WHERE id = $3`, hash, expiry, u.ID); err != nil {
        return err
    }
    payload, err := json.Marshal(map[string]interface{}{
        "token":              token,
        "user_name":          u.Name,
        "expires_in_minutes": int(time.Until(expiry).Minutes() + 0.5),
    })
    if err != nil {
        return err
    }
    if _, err = tx.ExecContext(ctx,
        `INSERT INTO email_outbox (recipient_email, subject, template_type, payload, dedupe_key) VALUES ($1, 'Reset your Eventify password', 'PASSWORD_RESET', $2::jsonb, $3)`,
        u.Email, string(payload), "pwreset:"+hash[:32]); err != nil {
        return err
    }
    return tx.Commit()
}

// consumeResetSQL checks the token, sets the new password, consumes the token, ends every session and queues the "password
// changed" email, all in one statement. Two simultaneous requests with one token cannot both succeed: the second waits for the
// first row lock, then finds the token gone (F421).
const consumeResetSQL = `
WITH u AS (
  UPDATE users
  SET password_hash = $2, reset_token = NULL, reset_token_expiry = NULL, password_changed_at = now(), updated_at = now()
  WHERE reset_token = $1 AND reset_token_expiry > now()
  RETURNING id, name, email
), r AS (
  UPDATE refresh_tokens SET revoked = true
  WHERE revoked = false AND user_id IN (SELECT id FROM u)
), l AS (
  DELETE FROM login_attempts WHERE lower(email) IN (SELECT lower(email) FROM u)
), e AS (
  INSERT INTO email_outbox (recipient_email, subject, template_type, payload, dedupe_key)
  SELECT email, 'Your Eventify password was changed', 'PASSWORD_CHANGED',
         jsonb_build_object('user_name', name, 'changed_at', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')),
         'pwchanged:' || id::text || ':' || left($1, 32)
  FROM u
)
SELECT id FROM u`

// ConsumeResetToken completes a password reset. It returns ErrResetTokenInvalid when the token is unknown, expired or used.
func (r *PostgresAuthRepository) ConsumeResetToken(ctx context.Context, token, newPasswordHash string) (uuid.UUID, error) {
    var id uuid.UUID
    err := r.DB.GetContext(ctx, &id, consumeResetSQL, HashResetToken(token), newPasswordHash)
    if errors.Is(err, sql.ErrNoRows) {
        return uuid.Nil, ErrResetTokenInvalid
    }
    if err != nil {
        return uuid.Nil, fmt.Errorf("reset password: %w", err)
    }
    return id, nil
}
