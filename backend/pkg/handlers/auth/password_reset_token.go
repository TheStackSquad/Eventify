// backend/pkg/handlers/auth/password_reset_token.go
package auth

import (
	"errors"
    "net/http"

	"github.com/eventify/backend/pkg/models"
    repoauth "github.com/eventify/backend/pkg/repository/auth"
    "github.com/rs/zerolog/log"
	"github.com/gin-gonic/gin"
)

// VerifyResetToken checks if the token in the URL is still valid
func (h *AuthHandler) VerifyResetToken(c *gin.Context) {
	var in struct {
        Token string `json:"token"`
    }
    _ = c.ShouldBindJSON(&in) // the token travels in the body, never in a URL (F410)
    token := in.Token
	if token == "" {
		c.JSON(http.StatusBadRequest, models.PasswordResetResponse{
			Message: "Reset token is required.",
			Valid:   false,
		})
		return
	}

	isValid, err := h.AuthService.VerifyResetToken(c.Request.Context(), token)
	if err != nil || !isValid {
		c.JSON(http.StatusUnauthorized, models.PasswordResetResponse{
			Message: "Invalid or expired reset token.",
			Valid:   false,
		})
		return
	}

	c.JSON(http.StatusOK, models.PasswordResetResponse{
		Message: "Reset token is valid.",
		Valid:   true,
	})
}

// ResetPassword updates the password and kills all active sessions
func (h *AuthHandler) ResetPassword(c *gin.Context) {
	var req models.ResetPasswordRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"message": "Invalid request payload."})
		return
	}

	if code, msg, ok := checkPassword(req.NewPassword); !ok {
        // checked before the token is used, so a refused password does not use up the link (F424)
        c.JSON(http.StatusBadRequest, gin.H{"code": code, "message": msg})
        return
    }

    err := h.AuthService.ResetPassword(c.Request.Context(), req.Token, req.NewPassword)
	if err != nil {
        if errors.Is(err, repoauth.ErrResetTokenInvalid) {
            c.JSON(http.StatusUnauthorized, gin.H{"message": "Failed to reset password. Link may be expired."})
            return
        }
        log.Error().Err(err).Msg("Auth: password reset failed")
        c.JSON(http.StatusServiceUnavailable, gin.H{"message": "Could not reset the password right now. Please try again."})
        return
    }

	c.JSON(http.StatusOK, models.PasswordResetResponse{
		Message: "Password reset successful! Please log in with your new password.",
	})
}
