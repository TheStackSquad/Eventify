// backend/pkg/utils/ticket_utils.go

package utils

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"regexp"
	"strings"
	"time"
)

const (
	// localDevTicketSigningSecret is only used when running outside release/production mode
	// and TICKET_SIGNING_SECRET is not configured.
	localDevTicketSigningSecret = "local-dev-secret-key-12345"
	ticketSignatureHexLen       = 8
)

// ErrMissingTicketSigningSecret is returned when TICKET_SIGNING_SECRET is required
// (such as in release/production mode) but not set.
var ErrMissingTicketSigningSecret = errors.New("TICKET_SIGNING_SECRET is required")

// isReleaseMode reports whether the process is configured for release or production execution.
func isReleaseMode() bool {
	mode := strings.ToLower(strings.TrimSpace(os.Getenv("GIN_MODE")))
	if mode == "" {
		mode = strings.ToLower(strings.TrimSpace(os.Getenv("APP_ENV")))
	}
	return mode == "release" || mode == "production" || mode == "prod"
}

// getTicketSigningSecret resolves the HMAC signing key from the environment.
// In release/production mode, a missing secret fails closed with ErrMissingTicketSigningSecret.
func getTicketSigningSecret() (string, error) {
	secret := strings.TrimSpace(os.Getenv("TICKET_SIGNING_SECRET"))
	if secret != "" {
		return secret, nil
	}

	if isReleaseMode() {
		return "", ErrMissingTicketSigningSecret
	}

	return localDevTicketSigningSecret, nil
}

// computeTicketSignature returns the truncated hex-encoded HMAC-SHA256 digest for payload.
func computeTicketSignature(secret string, payload string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(payload))
	return hex.EncodeToString(mac.Sum(nil))[:ticketSignatureHexLen]
}

// GenerateUniqueTicketCode creates a cryptographically signed ticket code.
// Format: [RefSuffix]-[Index]-[HMAC_Signature]
func GenerateUniqueTicketCode(baseRef string, index int) (string, error) {
	secret, err := getTicketSigningSecret()
	if err != nil {
		return "", err
	}

	// 1. Derive the primary reference suffix (up to the last 9 characters).
	refSuffix := baseRef
	if len(baseRef) > 9 {
		refSuffix = baseRef[len(baseRef)-9:]
	}
	paddedIndex := fmt.Sprintf("%03d", index+1)

	// 2. Build the payload and sign it with HMAC-SHA256.
	payload := fmt.Sprintf("%s-%s", refSuffix, paddedIndex)
	signature := computeTicketSignature(secret, payload)

	// Example output: VL9IHU2M9-001-f3a2b1c0
	return fmt.Sprintf("%s-%s", payload, signature), nil
}

// VerifyTicketOffline allows a scanner to verify a ticket without database access.
// Returns false if the secret is unavailable in release mode, the format is invalid,
// or the signature does not match.
func VerifyTicketOffline(code string) bool {
	secret, err := getTicketSigningSecret()
	if err != nil {
		return false
	}

	// Format: [RefSuffix]-[Index]-[HMAC_Signature]
	parts := strings.Split(code, "-")
	if len(parts) != 3 {
		return false
	}

	payload := fmt.Sprintf("%s-%s", parts[0], parts[1])
	expectedSignature := computeTicketSignature(secret, payload)

	// Constant-time comparison prevents timing side-channel leaks.
	return hmac.Equal([]byte(parts[2]), []byte(expectedSignature))
}

// GenerateUniqueTransactionReference generates a timestamped transaction reference
// suffixed with 4 cryptographically random bytes.
func GenerateUniqueTransactionReference() string {
	timestamp := time.Now().UnixMilli()
	randomBytes := make([]byte, 4)
	if _, err := rand.Read(randomBytes); err != nil {
		return fmt.Sprintf("TIX_%d_ERR", timestamp)
	}
	return fmt.Sprintf("TIX_%d_%s", timestamp, hex.EncodeToString(randomBytes))
}

// GenerateSlug converts a title into a lowercase hyphen-delimited URL slug.
func GenerateSlug(title string) string {
	slug := strings.ToLower(title)
	// Replace non-alphanumeric runs with hyphens.
	reg := regexp.MustCompile("[^a-z0-9]+")
	slug = reg.ReplaceAllString(slug, "-")
	// Trim leading and trailing hyphens.
	return strings.Trim(slug, "-")
}