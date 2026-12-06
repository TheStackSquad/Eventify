//backend/pkg/services/vendor/leaderboard_worker.go

package vendor

import (
	"context"
	"fmt"
	"regexp"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/rs/zerolog/log"
)

const leaderboardRefreshTimeout = 2 * time.Minute

var viewNameFormat = regexp.MustCompile(`^[a-z_][a-z0-9_]*$`)

// StartLeaderboardRefreshWorker refreshes the materialized view on every tick
func StartLeaderboardRefreshWorker(ctx context.Context, db *sqlx.DB, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	// Refresh immediately on start
	refreshLeaderboard(ctx, db)

	for {
		select {
		case <-ctx.Done():
			log.Info().Msg("Leaderboard refresh worker stopped")
			return
		case <-ticker.C:
			refreshLeaderboard(ctx, db)
		}
	}
}

func refreshLeaderboard(ctx context.Context, db *sqlx.DB) {
	start := time.Now()
	ctx, cancel := context.WithTimeout(ctx, leaderboardRefreshTimeout)
	defer cancel()

	if err := refreshView(ctx, db, "vendor_of_the_month"); err != nil {
		log.Error().Err(err).Msg("Failed to refresh vendor_of_the_month materialized view")
		return
	}

	log.Info().
		Dur("duration_ms", time.Since(start)).
		Msg("Vendor leaderboard refreshed successfully")
}

// refreshView refreshes a materialized view without blocking readers. CONCURRENTLY is only allowed on a
// view that already holds data, so the first refresh of an empty one is a plain refresh.
// name must be a fixed identifier from the code, never user input; the format check makes that a rule.
func refreshView(ctx context.Context, db *sqlx.DB, name string) error {
	if !viewNameFormat.MatchString(name) {
		return fmt.Errorf("invalid view name %q", name)
	}

	var populated bool
	if err := db.GetContext(ctx, &populated, `SELECT ispopulated FROM pg_matviews WHERE matviewname = $1`, name); err != nil {
		return err
	}

	stmt := "REFRESH MATERIALIZED VIEW CONCURRENTLY " + name
	if !populated {
		stmt = "REFRESH MATERIALIZED VIEW " + name
	}
	_, err := db.ExecContext(ctx, stmt)
	return err
}