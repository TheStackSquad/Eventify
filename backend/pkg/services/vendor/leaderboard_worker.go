//backend/pkg/services/vendor/leaderboard_worker.go

package vendor

import (
	"context"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/rs/zerolog/log"
)

// StartLeaderboardRefreshWorker refreshes the materialized view hourly
func StartLeaderboardRefreshWorker(ctx context.Context, db *sqlx.DB, interval time.Duration) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	// Refresh immediately on start
	refreshLeaderboard(db)

	for {
		select {
		case <-ctx.Done():
			log.Info().Msg("Leaderboard refresh worker stopped")
			return
		case <-ticker.C:
			refreshLeaderboard(db)
		}
	}
}

func refreshLeaderboard(db *sqlx.DB) {
	start := time.Now()
	_, err := db.Exec("REFRESH MATERIALIZED VIEW CONCURRENTLY vendor_of_the_month")
	if err != nil {
		log.Error().Err(err).Msg("Failed to refresh vendor_of_the_month materialized view")
		return
	}

	log.Info().
		Dur("duration_ms", time.Since(start)).
		Msg("Vendor leaderboard refreshed successfully")
}

// refreshView refreshes a materialized view without blocking readers. CONCURRENTLY is only allowed on a
// view that already holds data, so the first refresh of an empty one is a plain refresh.
// name must be a fixed identifier from the code, never user input.
// func refreshView(ctx context.Context, db *sqlx.DB, name string) error {
// 	var populated bool
// 	if err := db.GetContext(ctx, &populated, `SELECT ispopulated FROM pg_matviews WHERE matviewname = $1`, name); err != nil {
// 		return err
// 	}
// 	stmt := "REFRESH MATERIALIZED VIEW CONCURRENTLY " + name
// 	if !populated {
// 		stmt = "REFRESH MATERIALIZED VIEW " + name
// 	}
// 	_, err := db.ExecContext(ctx, stmt)
// 	return err
// }