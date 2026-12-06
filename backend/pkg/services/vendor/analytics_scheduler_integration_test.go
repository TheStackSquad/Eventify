// backend/pkg/services/vendor/analytics_scheduler_integration_test.go

package vendor

import (
	"context"
	"testing"

	"github.com/eventify/backend/pkg/testhelper"
	"github.com/stretchr/testify/require"
)

func TestPopulateEmptyViews_FillsAnEmptyView(t *testing.T) {
	db := testhelper.NewTestDB(t)
	ctx := context.Background()
	const name = "zz_test_unpopulated_view"

	db.MustExec(`DROP MATERIALIZED VIEW IF EXISTS ` + name)
	db.MustExec(`CREATE MATERIALIZED VIEW ` + name + ` AS SELECT 1 AS n WITH NO DATA`)
	t.Cleanup(func() { db.MustExec(`DROP MATERIALIZED VIEW IF EXISTS ` + name) })

	populated := func() bool {
		var p bool
		require.NoError(t, db.GetContext(ctx, &p, `SELECT ispopulated FROM pg_matviews WHERE matviewname = $1`, name))
		return p
	}
	require.False(t, populated(), "the view must start empty for this test to mean anything")

	require.NoError(t, populateEmptyViews(ctx, db))
	require.True(t, populated())

	// nothing left to fill: a second call changes nothing and does not fail
	require.NoError(t, populateEmptyViews(ctx, db))
}

func TestRefreshVendorAnalytics_FirstRunOnAnEmptyView(t *testing.T) {
	db := testhelper.NewTestDB(t)
	ctx := context.Background()

	db.MustExec(`REFRESH MATERIALIZED VIEW vendor_daily_metrics WITH NO DATA`)
	t.Cleanup(func() { db.MustExec(`REFRESH MATERIALIZED VIEW vendor_daily_metrics`) })

	// Before the fix this failed: "CONCURRENTLY cannot be used when the materialized view is not populated".
	require.NoError(t, refreshVendorAnalyticsMaterializedView(ctx, db))

	var populated bool
	require.NoError(t, db.GetContext(ctx, &populated, `SELECT ispopulated FROM pg_matviews WHERE matviewname = 'vendor_daily_metrics'`))
	require.True(t, populated)
}