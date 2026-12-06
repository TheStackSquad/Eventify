// backend/pkg/services/auth/auth_write_service.go

package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"sync"
	"time"

	"github.com/eventify/backend/pkg/models"
	repoauth "github.com/eventify/backend/pkg/repository/auth"
	repoevent "github.com/eventify/backend/pkg/repository/event"
	repovendor "github.com/eventify/backend/pkg/repository/vendor"
	servicejwt "github.com/eventify/backend/pkg/services/jwt"
	"github.com/google/uuid"
	"github.com/rs/zerolog/log"
	"golang.org/x/crypto/bcrypt"
)

const (
	RotationGracePeriod    = 30 * time.Second
	TokenCacheTTL          = 35 * time.Second
	shortRefreshTTL        = 3600 * 24
	persistentRefreshTTL   = 3600 * 24 * 30
)

type authWriteService struct {
	authReadService
	authRepo         repoauth.AuthRepository
	refreshTokenRepo repoauth.RefreshTokenRepository
	jwtService       *servicejwt.JWTService
	vendorRepo       repovendor.VendorRepository
	eventRepo        repoevent.EventRepository

	tokenCache       map[string]*cachedTokenPair
	tokenCacheMutex  sync.RWMutex
    refreshLocks     [64]sync.Mutex
}

type cachedTokenPair struct {
	Tokens    *TokenPair
	UserID    uuid.UUID
	CreatedAt time.Time
}

func NewAuthService(
	auth repoauth.AuthRepository,
	token repoauth.RefreshTokenRepository,
	vendor repovendor.VendorRepository,
	event repoevent.EventRepository,
	jwt *servicejwt.JWTService,
) AuthService {
	readService := authReadService{
		authRepo:         auth,
		vendorRepo:       vendor,
		eventRepo:        event,
		jwtService:       jwt,
		refreshTokenRepo: token,
	}

	service := &authWriteService{
		authReadService:  readService,
		authRepo:         auth,
		refreshTokenRepo: token,
		vendorRepo:       vendor,
		eventRepo:        event,
		jwtService:       jwt,
		tokenCache:       make(map[string]*cachedTokenPair),
	}

	go service.cleanupTokenCache()
	return service
}

func (s *authWriteService) evictExpiredCacheEntries() {
	s.tokenCacheMutex.Lock()
	defer s.tokenCacheMutex.Unlock()
	now := time.Now()
	for key, cached := range s.tokenCache {
		if now.Sub(cached.CreatedAt) >= TokenCacheTTL {
			delete(s.tokenCache, key)
		}
	}
}

func (s *authWriteService) cleanupTokenCache() {
	ticker := time.NewTicker(1 * time.Minute)
	defer ticker.Stop()
	for range ticker.C {
		s.evictExpiredCacheEntries()
	}
}

func sha256Hash(s string) []byte {
	h := sha256.New()
	h.Write([]byte(s))
	return h.Sum(nil)
}

func (s *authWriteService) Signup(ctx context.Context, user *models.User) (uuid.UUID, error) {
	hashedPassword, err := bcrypt.GenerateFromPassword([]byte(user.Password), bcrypt.DefaultCost)
	if err != nil {
		return uuid.Nil, err
	}
	user.PasswordHash = string(hashedPassword)
user.Role = models.RoleCustomer
user.Email = normalizeEmail(user.Email)
user.ID = uuid.Nil // the id is always generated on our side, never taken from the request
	return s.authRepo.CreateUser(ctx, user)
}

func (s *authWriteService) Login(
	ctx context.Context,
	email, password, ipAddress, userAgent string,
	rememberMe bool,
) (*models.UserProfile, *TokenPair, error) {

	log.Debug().
		Str("email", email).
		Bool("rememberMe", rememberMe).
		Msg("Login attempt")

	email = normalizeEmail(email)

    // Account lock check
	locked, _, err := s.authRepo.IsAccountLocked(ctx, email)
	if err != nil {
		return nil, nil, err
	}
	if locked {
		return nil, nil, ErrAccountLocked
	}

	// Fetch user
	user, err := s.authRepo.GetUserByEmail(ctx, email)
    if err != nil {
        // An unknown email: spend the time of a real password check and keep no record of the attempt.
        _ = bcrypt.CompareHashAndPassword(getDummyPasswordHash(), []byte(password))
        return nil, nil, ErrInvalidCredentials
    }

	// Verify password
	err = bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(password))
	if err != nil {
		if recordErr := s.authRepo.RecordLoginAttempt(ctx, email, false); recordErr != nil {
			log.Error().Err(recordErr).Msg("Failed to record login attempt")
		}
		return nil, nil, ErrInvalidCredentials
	}

	if recordErr := s.authRepo.RecordLoginAttempt(ctx, email, true); recordErr != nil {
		log.Error().Err(recordErr).Msg("Failed to record login attempt")
	}
	if updateErr := s.authRepo.UpdateLastLogin(ctx, user.ID); updateErr != nil {
		log.Error().Err(updateErr).Msg("Failed to update last login timestamp")
	}

	// Determine refresh token expiry based on rememberMe flag
	refreshExpiry := persistentRefreshTTL
	if !rememberMe {
		refreshExpiry = shortRefreshTTL
	}

	// Generate token pair
	tokens, err := s.generateTokenPair(ctx, user.ID.String(), refreshExpiry, nil, ipAddress, userAgent)
	if err != nil {
		return nil, nil, err
	}

	// Fetch vendor/event data concurrently
	var vendorID *uuid.UUID
	var hasEvents bool
	var wg sync.WaitGroup

	wg.Add(2)
	go func() {
		defer wg.Done()
		vendorID, _ = s.authRepo.GetVendorIDByOwnerID(ctx, user.ID)
	}()
	go func() {
		defer wg.Done()
		if s.eventRepo != nil {
			hasEvents, _ = s.eventRepo.HasEventsByOrganizer(ctx, user.ID)
		}
	}()
	wg.Wait()

	return user.ToUserProfile(vendorID, hasEvents), tokens, nil
}

func (s *authWriteService) Logout(ctx context.Context, userID uuid.UUID, refreshToken string, accessToken string) error {
	if refreshToken != "" {
		if err := s.refreshTokenRepo.RevokeRefreshToken(ctx, userID, refreshToken); err != nil {
			log.Warn().Err(err).Msg("Failed to revoke refresh token on logout")
		}
	}

	if accessToken != "" {
		claims, err := s.jwtService.ValidateAccessToken(accessToken)
		if err == nil {
			if err := s.authRepo.BlacklistToken(ctx, accessToken, claims.ExpiresAt.Time); err != nil {
				log.Error().Err(err).Msg("Failed to blacklist access token")
			}
		}
	}
	return nil
}

func (s *authWriteService) RefreshToken(
	ctx context.Context,
	oldTokenStr string,
	absoluteTimeout time.Duration,
	ipAddress string,
	userAgent string,
) (uuid.UUID, *TokenPair, error) {
	_, err := s.jwtService.ValidateRefreshToken(oldTokenStr)
	if err != nil {
		return uuid.Nil, nil, ErrSessionExpired
	}

	tokenHash := hex.EncodeToString(sha256Hash(oldTokenStr))

    // One refresh at a time per token (F404): a second request for the same token waits, then finds it consumed
    // and takes the grace-window path, which returns the tokens the first request issued.
    lock := &s.refreshLocks[(int(tokenHash[0])*31+int(tokenHash[1]))%len(s.refreshLocks)]
    lock.Lock()
    defer lock.Unlock()
	storedToken, err := s.refreshTokenRepo.GetByHash(ctx, tokenHash)
	if err != nil || storedToken == nil {
		return uuid.Nil, nil, ErrSessionExpired
	}

	if storedToken.Revoked {
		return uuid.Nil, nil, ErrSessionExpired
	}

	userID := storedToken.UserID

	// F405: a token past the expiry stored with it is dead, whatever its signed lifetime says.
    if !storedToken.ExpiresAt.IsZero() && !time.Now().Before(storedToken.ExpiresAt) {
        _ = s.refreshTokenRepo.RevokeRefreshToken(ctx, userID, oldTokenStr)
        return uuid.Nil, nil, ErrSessionExpired
    }

    // F406: the absolute limit counts from the first login of the session, not from the newest token.
    sessionStart := storedToken.SessionStartedAt
    if sessionStart.IsZero() {
        sessionStart = storedToken.CreatedAt
    }
    if time.Since(sessionStart) >= absoluteTimeout {
		log.Info().Str("user_id", userID.String()).Msg("Session reached absolute timeout")
		_ = s.refreshTokenRepo.RevokeRefreshToken(ctx, userID, oldTokenStr)
		return uuid.Nil, nil, ErrSessionExpired
	}

	originalIP, originalUA, metaErr := s.GetRefreshTokenMetadata(ctx, tokenHash)
	if metaErr == nil && originalIP != "" && originalUA != "" {
		suspicious, reason := s.ValidateTokenMetadata(
			ctx, userID, ipAddress, userAgent, originalIP, originalUA,
		)
		if suspicious {
			log.Warn().
				Str("user_id", userID.String()).
				Str("reason", reason).
				Msg("Suspicious activity detected during token refresh")
		}
	}

	// A rotated token lives as long as the one it replaces (24 hours for a browser session, 30 days for "remember me"),
    // and never past the absolute end of the session (F405, F406).
    childLife := int(storedToken.ExpiresAt.Sub(storedToken.CreatedAt).Seconds())
    if childLife <= 0 {
        childLife = persistentRefreshTTL
    }
    if left := int((absoluteTimeout - time.Since(sessionStart)).Seconds()); left > 0 && left < childLife {
        childLife = left
    }

    if storedToken.ConsumedAt != nil {
		timeSinceConsumed := time.Since(*storedToken.ConsumedAt)

		if timeSinceConsumed >= RotationGracePeriod {
			log.Warn().
				Str("user_id", userID.String()).
				Msg("Token used after grace period, revoking family")
			_ = s.refreshTokenRepo.RevokeFamily(ctx, storedToken.ID)
			return uuid.Nil, nil, ErrTokenReused
		}

		cacheKey := tokenHash
		s.tokenCacheMutex.RLock()
		cached, exists := s.tokenCache[cacheKey]
		s.tokenCacheMutex.RUnlock()

		if exists && time.Since(cached.CreatedAt) < TokenCacheTTL {
			log.Debug().Msg("Returning cached tokens within grace period")
			return cached.UserID, cached.Tokens, nil
		}

		log.Debug().Msg("Cache miss within grace period, generating new tokens")
        tokens, err := s.generateTokenPair(ctx, userID.String(), childLife, &storedToken.ID, ipAddress, userAgent)
		if err != nil {
			return uuid.Nil, nil, err
		}

		s.tokenCacheMutex.Lock()
		s.tokenCache[cacheKey] = &cachedTokenPair{
			Tokens:    tokens,
			UserID:    userID,
			CreatedAt: time.Now(),
		}
		s.tokenCacheMutex.Unlock()
		return userID, tokens, nil
	}

	if err := s.refreshTokenRepo.ConsumeToken(ctx, storedToken.ID); err != nil {
		log.Error().Err(err).Msg("Failed to mark token as consumed")
        return uuid.Nil, nil, err
    }

    tokens, err := s.generateTokenPair(ctx, userID.String(), childLife, &storedToken.ID, ipAddress, userAgent)
	if err != nil {
		return uuid.Nil, nil, err
	}

	cacheKey := tokenHash
	s.tokenCacheMutex.Lock()
	s.tokenCache[cacheKey] = &cachedTokenPair{
		Tokens:    tokens,
		UserID:    userID,
		CreatedAt: time.Now(),
	}
	s.tokenCacheMutex.Unlock()

	log.Debug().Str("user_id", userID.String()).Msg("Token rotated successfully")
	return userID, tokens, nil
}

func (s *authWriteService) ForgotPassword(ctx context.Context, email string) (string, error) {
	user, err := s.authRepo.GetUserByEmail(ctx, email)
	if err != nil {
		return "", nil
	}

	token, err := s.generateSecureToken()
	if err != nil {
		return "", err
	}

	expiry := time.Now().Add(15 * time.Minute)
	if err := s.authRepo.SavePasswordResetToken(ctx, user.Email, token, expiry); err != nil {
		return "", err
	}
	return token, nil
}

func (s *authWriteService) ResetPassword(ctx context.Context, token, newPassword string) error {
    // The production repository checks the token, sets the password, ends every session and queues the notice in one statement (F421).
    if rc, ok := s.authRepo.(resetConsumer); ok {
        hashed, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
        if err != nil {
            return err
        }
        _, err = rc.ConsumeResetToken(ctx, token, string(hashed))
        return err
    }
	user, err := s.authRepo.GetUserByResetToken(ctx, token)
	if err != nil {
		return err
	}

	hashedPassword, err := bcrypt.GenerateFromPassword([]byte(newPassword), bcrypt.DefaultCost)
	if err != nil {
		return err
	}

	if err := s.authRepo.UpdatePassword(ctx, user.ID, string(hashedPassword)); err != nil {
		return err
	}

	_ = s.authRepo.ClearPasswordResetToken(ctx, user.ID)
	return s.refreshTokenRepo.RevokeAllUserTokens(ctx, user.ID)
}

func (s *authWriteService) BlacklistToken(ctx context.Context, token string, expiry time.Time) error {
	if token == "" {
		return nil
	}
	return s.authRepo.BlacklistToken(ctx, token, expiry)
}

func (s *authWriteService) IsTokenBlacklisted(ctx context.Context, token string) (bool, error) {
	if token == "" {
		return false, nil
	}
	return s.authRepo.IsTokenBlacklisted(ctx, token)
}

func (s *authWriteService) generateTokenPair(
	ctx context.Context,
	userID string,
	refreshExpiry int,
	parentID *uuid.UUID,
	ipAddress string,
	userAgent string,
) (*TokenPair, error) {
	uID, err := uuid.Parse(userID)
	if err != nil {
		return nil, err
	}

	accessToken, err := s.jwtService.GenerateAccessToken(userID)
	if err != nil {
		return nil, err
	}

	refreshToken, err := s.jwtService.GenerateRefreshToken(userID)
	if err != nil {
		return nil, err
	}

	if refreshExpiry <= 0 {
		refreshExpiry = 3600 * 24 * 30
	}

	_, err = s.refreshTokenRepo.SaveRefreshToken(
		ctx, uID, refreshToken, refreshExpiry, parentID, ipAddress, userAgent,
	)
	if err != nil {
		return nil, err
	}

	return &TokenPair{
		AccessToken:  accessToken,
		RefreshToken: refreshToken,
	}, nil
}

func (s *authWriteService) generateSecureToken() (string, error) {
	bytes := make([]byte, 32)
	if _, err := rand.Read(bytes); err != nil {
		return "", err
	}
	return hex.EncodeToString(bytes), nil
}