// backend/pkg/services/auth/auth_reset_consume_test.go

package auth

import (
    "testing"

    repoauth "github.com/eventify/backend/pkg/repository/auth"
)

// The production repository must implement resetConsumer. If this stops compiling, ResetPassword would silently fall back to the
// older, raceable path in production.
func TestPostgresRepositoryIsAResetConsumer(t *testing.T) {
    var _ resetConsumer = (*repoauth.PostgresAuthRepository)(nil)
}
