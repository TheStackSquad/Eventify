// backend/pkg/services/auth/auth_reset_consume.go

package auth

import (
    "context"

    "github.com/google/uuid"
)

// resetConsumer is implemented by the Postgres repository: it checks the reset token, sets the new password, ends every session and
// queues the "password changed" email in ONE statement, so two simultaneous requests with one token cannot both succeed (F421).
// ResetPassword uses it whenever the repository has it. Test doubles that predate it take the older step-by-step path.
type resetConsumer interface {
    ConsumeResetToken(ctx context.Context, token, newPasswordHash string) (uuid.UUID, error)
}
