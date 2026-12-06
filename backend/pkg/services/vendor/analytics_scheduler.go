//backend/pkg/services/vendor/analytics_scheduler.go

package vendor

import (
	"context"
	"fmt"
	"time"

	"github.com/jmoiron/sqlx"
	"github.com/rs/zerolog/log"
)

// ============================================================================
// ANALYTICS MATERIALIZED VIEW REFRESH WORKER
// Refreshes vendor_daily_metrics materialized view periodically
// ============================================================================

// StartAnalyticsRefreshWorker runs a background job to refresh analytics
// materialized views at the specified interval
func StartAnalyticsRefreshWorker(ctx context.Context, db *sqlx.DB, refreshInterval time.Duration) {
	log.Info().
		Dur("interval", refreshInterval).
		Msg("Starting vendor analytics refresh worker")

	// Initial refresh on startup
	if err := refreshVendorAnalyticsMaterializedView(ctx, db); err != nil {
		log.Error().
			Err(err).
			Msg("Failed initial analytics refresh on startup")
	} else {
		log.Info().Msg("Initial analytics refresh completed successfully")
	}

	// Start periodic refresh
	ticker := time.NewTicker(refreshInterval)
	defer ticker.Stop()

	go func() {
		for {
			select {
			case <-ticker.C:
				// Execute refresh
				if err := refreshVendorAnalyticsMaterializedView(ctx, db); err != nil {
					log.Error().
						Err(err).
						Msg("Scheduled analytics refresh failed")
				} else {
					log.Info().
						Dur("interval", refreshInterval).
						Msg("Scheduled analytics refresh completed successfully")
				}

			case <-ctx.Done():
				// Graceful shutdown
				log.Info().Msg("Analytics refresh worker shutting down gracefully")
				return
			}
		}
	}()

	log.Info().Msg("Vendor analytics refresh worker started successfully")
}

// populateEmptyViews fills every materialized view that has never held data with a plain refresh.
// Postgres refuses REFRESH ... CONCURRENTLY on such a view, and refresh_vendor_analytics() refreshes
// concurrently, so the first run on a new database would otherwise fail every time.
// The names come from the catalog and are checked, never taken from user input.
func populateEmptyViews(ctx context.Context, db *sqlx.DB) error {
	var names []string
	if err := db.SelectContext(ctx, &names,
		`SELECT matviewname FROM pg_matviews WHERE schemaname = current_schema() AND NOT ispopulated`); err != nil {
		return err
	}
	for _, name := range names {
		if !viewNameFormat.MatchString(name) {
			return fmt.Errorf("unexpected materialized view name %q", name)
		}
		if _, err := db.ExecContext(ctx, "REFRESH MATERIALIZED VIEW "+name); err != nil {
			return fmt.Errorf("populating %s: %w", name, err)
		}
		log.Info().Str("view", name).Msg("Populated an empty materialized view")
	}
	return nil
}

// refreshVendorAnalyticsMaterializedView executes the refresh function
func refreshVendorAnalyticsMaterializedView(ctx context.Context, db *sqlx.DB) error {
	startTime := time.Now()

	log.Debug().Msg("Starting vendor analytics materialized view refresh")

	if err := populateEmptyViews(ctx, db); err != nil {
		return err
	}

	// Execute the PostgreSQL function that refreshes the materialized view
	if _, err := db.ExecContext(ctx, "SELECT refresh_vendor_analytics()"); err != nil {
		return err
	}

	log.Info().
		Dur("duration_ms", time.Since(startTime)).
		Msg("Vendor analytics materialized view refreshed")

	return nil
}

// ============================================================================
// OPTIONAL: MANUAL REFRESH ENDPOINT (for debugging/admin purposes)
// ============================================================================

// RefreshAnalyticsNow triggers an immediate refresh (can be called from admin API)
func RefreshAnalyticsNow(ctx context.Context, db *sqlx.DB) error {
	log.Info().Msg("Manual analytics refresh triggered")

	err := refreshVendorAnalyticsMaterializedView(ctx, db)
	if err != nil {
		log.Error().
			Err(err).
			Msg("Manual analytics refresh failed")
		return err
	}

	log.Info().Msg("Manual analytics refresh completed successfully")
	return nil
}