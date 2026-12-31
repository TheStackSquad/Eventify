// backend/pkg/repository/event/event_read_repo.go

package event

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"log"

	"github.com/eventify/backend/pkg/models"
	"github.com/google/uuid"
	"github.com/lib/pq"
)

const(
	txMaxAttempts = 3
	txLockTimeout = "3s"
)

// GetEventByID retrieves an event with its ticket tiers 
func (r *postgresEventRepository) GetEventByID(
	ctx context.Context,
	eventID uuid.UUID,
	userID *uuid.UUID, 
) (*models.Event, error) {
	log.Printf("🔍 [GetEventByID START] Fetching event: %s", eventID)
	
	query := `
		SELECT 
			e.id, e.organizer_id, e.event_title, e.event_description, e.event_slug,
			e.category, e.event_type, e.event_image_url, e.venue_name, e.venue_address,
			e.city, e.state, e.country, e.virtual_platform, e.meeting_link,
			e.start_date, e.end_date, e.max_attendees, e.paystack_subaccount_code,
			e.tags, e.is_deleted, e.deleted_at, e.created_at, e.updated_at, e.version,
			COALESCE(
				json_agg(
					json_build_object(
						'id', tt.id,
						'tierName', tt.name,
						'price', tt.price_kobo,
						'quantity', tt.capacity,
						'description', tt.description,
						'soldCount', tt.sold,
						'available', tt.available
					) ORDER BY tt.price_kobo ASC
				) FILTER (WHERE tt.id IS NOT NULL),
				'[]'
			) as ticket_tiers
		FROM events e
		LEFT JOIN ticket_tiers tt ON e.id = tt.event_id
		WHERE e.id = $1 AND e.is_deleted = false
		GROUP BY e.id
	`

	var event models.Event
	var ticketTiersJSON []byte
	var tags pq.StringArray

	err := r.db.QueryRowContext(ctx, query, eventID).Scan(
		&event.ID, &event.OrganizerID, &event.EventTitle, &event.EventDescription,
		&event.EventSlug, &event.Category, &event.EventType, &event.EventImageURL,
		&event.VenueName, &event.VenueAddress, &event.City, &event.State,
		&event.Country, &event.VirtualPlatform, &event.MeetingLink,
		&event.StartDate, &event.EndDate, &event.MaxAttendees,
		&event.PaystackSubaccountCode, &tags, &event.IsDeleted,
		&event.DeletedAt, &event.CreatedAt, &event.UpdatedAt,
		&event.Version,
		&ticketTiersJSON,
	)

	if err != nil {
		if err == sql.ErrNoRows {
			return nil, fmt.Errorf("event not found")
		}
		return nil, fmt.Errorf("failed to fetch event: %w", err)
	}

	// Handle ticket tiers
	if len(ticketTiersJSON) > 0 && string(ticketTiersJSON) != "[]" {
		if err := json.Unmarshal(ticketTiersJSON, &event.TicketTiers); err != nil {
			return nil, fmt.Errorf("failed to parse ticket tiers: %w", err)
		}
		
		// Kobo to Naira Conversion
		for i := range event.TicketTiers {
			koboValue := int64(event.TicketTiers[i].Price)
			nairaValue := float64(koboValue) / 100.0
			
			event.TicketTiers[i].PriceKobo = koboValue 
			event.TicketTiers[i].Price = nairaValue
		}
	} else {
		event.TicketTiers = []models.TicketTier{}
	}

	event.Tags = []string(tags)

	log.Printf("🎉 [GetEventByID COMPLETE] Event %s retrieved successfully", eventID)
	return &event, nil
}

// EventQueryResult wraps the events slice with the true unpaginated total.
// Handlers use Total to return an accurate count to the client regardless
// of what LIMIT / OFFSET was applied.
type EventQueryResult struct {
	Events []*models.Event
	Total  int
}

// GetEvents retrieves events with optional filters.
// Returns EventQueryResult so callers always have the real total row count
// alongside the paginated slice — no second COUNT query needed.
func (r *postgresEventRepository) GetEvents(
	ctx context.Context,
	filters EventFilters,
) (*EventQueryResult, error) {
	// COUNT(*) OVER () is a window function: Postgres computes the total
	// matching rows once per result set and attaches it to every row.
	// We read it from the first row and discard the rest — single query,
	// accurate total, zero extra round-trips.
	query := `
		SELECT
			e.id, e.organizer_id, e.event_title, e.event_description, e.event_slug,
			e.category, e.event_type, e.event_image_url, e.venue_name, e.venue_address,
			e.city, e.state, e.country, e.virtual_platform, e.meeting_link,
			e.start_date, e.end_date, e.max_attendees, e.paystack_subaccount_code,
			e.tags, e.is_deleted, e.deleted_at, e.created_at, e.updated_at,
			COALESCE(
				json_agg(
					json_build_object(
						'id',          tt.id,
						'tierName',    tt.name,
						'price',       tt.price_kobo,
						'quantity',    tt.capacity,
						'description', tt.description,
						'soldCount',   tt.sold,
						'available',   tt.available
					) ORDER BY tt.price_kobo ASC
				) FILTER (WHERE tt.id IS NOT NULL),
				'[]'
			) AS ticket_tiers,
			COUNT(*) OVER () AS total_count
		FROM events e
		LEFT JOIN ticket_tiers tt ON e.id = tt.event_id
		WHERE e.is_deleted = $1
	`

	args := []interface{}{filters.IsDeleted}
	paramIndex := 2

	// -----------------------------------------------------------------------
	// Dynamic WHERE conditions
	// -----------------------------------------------------------------------

	if filters.OrganizerID != nil {
		query += fmt.Sprintf(" AND e.organizer_id = $%d", paramIndex)
		args = append(args, *filters.OrganizerID)
		paramIndex++
	}

	if filters.SearchTerm != nil {
		query += fmt.Sprintf(`
			AND (
				LOWER(e.event_title)       LIKE LOWER($%d)
				OR LOWER(e.event_description) LIKE LOWER($%d)
				OR LOWER(e.category)       LIKE LOWER($%d)
				OR LOWER(e.city)           LIKE LOWER($%d)
			)`, paramIndex, paramIndex, paramIndex, paramIndex)
		args = append(args, "%"+*filters.SearchTerm+"%")
		paramIndex++
	}

	if filters.Category != nil {
		query += fmt.Sprintf(" AND e.category = $%d", paramIndex)
		args = append(args, *filters.Category)
		paramIndex++
	}

	if filters.City != nil {
		query += fmt.Sprintf(" AND e.city = $%d", paramIndex)
		args = append(args, *filters.City)
		paramIndex++
	}

	if filters.State != nil {
		query += fmt.Sprintf(" AND e.state = $%d", paramIndex)
		args = append(args, *filters.State)
		paramIndex++
	}

	if filters.Country != nil {
		query += fmt.Sprintf(" AND e.country = $%d", paramIndex)
		args = append(args, *filters.Country)
		paramIndex++
	}

	if filters.EventType != nil {
		query += fmt.Sprintf(" AND e.event_type = $%d", paramIndex)
		args = append(args, *filters.EventType)
		paramIndex++
	}

	if filters.StartDate != nil {
		query += fmt.Sprintf(" AND e.start_date >= $%d", paramIndex)
		args = append(args, *filters.StartDate)
		paramIndex++
	}

	if filters.EndDate != nil {
		query += fmt.Sprintf(" AND e.end_date <= $%d", paramIndex)
		args = append(args, *filters.EndDate)
		paramIndex++
	}

	query += " GROUP BY e.id ORDER BY e.start_date DESC"

	// -----------------------------------------------------------------------
	// Pagination — applied after GROUP BY so window function sees all rows
	// -----------------------------------------------------------------------

	if filters.Limit > 0 {
		query += fmt.Sprintf(" LIMIT $%d", paramIndex)
		args = append(args, filters.Limit)
		paramIndex++
	}

	if filters.Offset > 0 {
		query += fmt.Sprintf(" OFFSET $%d", paramIndex)
		args = append(args, filters.Offset)
	}

	// -----------------------------------------------------------------------
	// Execute
	// -----------------------------------------------------------------------

	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("failed to query events: %w", err)
	}
	defer rows.Close()

	var events []*models.Event
	total := 0

	for rows.Next() {
		var event models.Event
		var ticketTiersJSON []byte
		var tags pq.StringArray
		var rowTotal int // window function value — same on every row

		err := rows.Scan(
			&event.ID, &event.OrganizerID, &event.EventTitle, &event.EventDescription,
			&event.EventSlug, &event.Category, &event.EventType, &event.EventImageURL,
			&event.VenueName, &event.VenueAddress, &event.City, &event.State,
			&event.Country, &event.VirtualPlatform, &event.MeetingLink,
			&event.StartDate, &event.EndDate, &event.MaxAttendees,
			&event.PaystackSubaccountCode, &tags, &event.IsDeleted,
			&event.DeletedAt, &event.CreatedAt, &event.UpdatedAt,
			&ticketTiersJSON,
			&rowTotal, // scan total_count from the window function
		)
		if err != nil {
			return nil, fmt.Errorf("failed to scan event: %w", err)
		}

		if len(ticketTiersJSON) > 0 {
			if err := json.Unmarshal(ticketTiersJSON, &event.TicketTiers); err != nil {
				return nil, fmt.Errorf("failed to parse ticket tiers for event %s: %w", event.ID, err)
			}
		}

		event.Tags = []string(tags)
		events = append(events, &event)

		// total_count is identical on every row — assigning each time is fine
		total = rowTotal
	}

	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("row iteration error: %w", err)
	}

	return &EventQueryResult{Events: events, Total: total}, nil
}

// GetEventTicketTiers retrieves all ticket tiers for an event
func (r *postgresEventRepository) GetEventTicketTiers(
	ctx context.Context,
	eventID uuid.UUID,
) ([]models.TicketTier, error) {
	
	query := `
		SELECT 
			id, event_id, name, description, price_kobo, 
			capacity, sold, available, created_at, updated_at
		FROM ticket_tiers
		WHERE event_id = $1
		ORDER BY price_kobo ASC
	`

	var tiers []models.TicketTier
	err := r.db.SelectContext(ctx, &tiers, query, eventID)
	if err != nil {
		return nil, fmt.Errorf("failed to get ticket tiers for event %s: %w", eventID, err)
	}

	return tiers, nil
}

// GetTierDetails retrieves details for a specific tier (for legacy name-based processing)
func (r *postgresEventRepository) GetTierDetails(
	ctx context.Context,
	eventID uuid.UUID,
	tierName string,
) (*models.TierDetails, error) { // ✅ Updated return type to models.TierDetails
	query := `
		SELECT 
			e.id as event_id,
			e.title as event_title, -- Changed from event_title to title to match DB schema
			e.end_date,
			tt.id as ticket_tier_id,
			tt.name,
			tt.price_kobo,
			tt.capacity,
			tt.sold,
			tt.available
		FROM events e
		JOIN ticket_tiers tt ON e.id = tt.event_id
		WHERE e.id = $1 
			AND tt.name = $2 
			AND e.is_deleted = false
			AND e.end_date > NOW()
	`

	var details models.TierDetails // ✅ Updated variable type
	err := r.db.GetContext(ctx, &details, query, eventID, tierName)
	if err != nil {
		if err == sql.ErrNoRows {
			return nil, fmt.Errorf("tier not found, event deleted, or event has already ended")
		}
		return nil, fmt.Errorf("failed to get fresh tier details: %w", err)
	}

	return &details, nil
}

// GetTierDetailsByID retrieves tier details using only the UUID
func (r *postgresEventRepository) GetTierDetailsByID(ctx context.Context, tierID uuid.UUID) (*models.TierDetails, error) {
    query := `
        SELECT 
            e.id as event_id,
            e.event_title,
            e.end_date,
            tt.id as ticket_tier_id,
            tt.name,
            tt.price_kobo,
            tt.capacity,
            tt.sold,
            tt.available
        FROM events e
        JOIN ticket_tiers tt ON e.id = tt.event_id
        WHERE tt.id = $1 
          AND e.is_deleted = false
          AND e.end_date > NOW()
    `
    
    var details models.TierDetails // Points to models package now
    err := r.db.GetContext(ctx, &details, query, tierID)
    if err != nil {
        if err == sql.ErrNoRows {
            		return nil, ErrTierUnavailable
        }
        return nil, fmt.Errorf("failed to get tier details by ID: %w", err)
    }
    
    return &details, nil
}

// CheckTicketAvailability checks if a specific tier has enough inventory
func (r *postgresEventRepository) CheckTicketAvailability(
	ctx context.Context,
	tierID uuid.UUID,
	quantity int32,
) (bool, error) {
	query := `
		SELECT available >= $1
		FROM ticket_tiers
		WHERE id = $2
	`

	var enough bool
	err := r.db.GetContext(ctx, &enough, query, quantity, tierID)
	if err != nil {
		if err == sql.ErrNoRows {
			return false, fmt.Errorf("ticket tier with ID %s does not exist", tierID)
		}
		return false, fmt.Errorf("availability check failed: %w", err)
	}

	return enough, nil
}

// GetEventWithStats retrieves event with analytics data
func (r *postgresEventRepository) GetEventWithStats(
	ctx context.Context,
	eventID uuid.UUID,
) (*EventWithStats, error) {
	// Get the event
	event, err := r.GetEventByID(ctx, eventID, nil)
	if err != nil {
		return nil, err
	}

	// Get stats
	statsQuery := `
		SELECT 
			COALESCE(COUNT(*), 0) as total_tickets_sold,
			COALESCE(SUM(price_paid), 0) as total_revenue
		FROM tickets
		WHERE event_id = $1
	`

	var stats EventWithStats
	stats.Event = event

	err = r.db.QueryRowContext(ctx, statsQuery, eventID).Scan(
		&stats.TotalTicketsSold,
		&stats.TotalRevenue,
	)

	if err != nil && err != sql.ErrNoRows {
		return nil, fmt.Errorf("failed to get stats: %w", err)
	}

	return &stats, nil
}



// GetEventsByOrganizer retrieves all events for a specific organizer.
// Delegates to GetEvents with OrganizerID set — reuses the same query,
// filters, and COUNT(*) OVER() total so the interface contract is satisfied
// without duplicating SQL.
// Set includeDeleted = true for organizer dashboard views that show soft-deleted events.
func (r *postgresEventRepository) GetEventsByOrganizer(
	ctx context.Context,
	organizerID uuid.UUID,
	includeDeleted bool,
) (*EventQueryResult, error) {
	filters := EventFilters{
		OrganizerID: &organizerID,
		IsDeleted:   false, // default: exclude deleted
	}

	if includeDeleted {
		// When the organizer wants to see their deleted events too,
		// we can't simply flip IsDeleted=true (that would exclude live events).
		// Run two queries and merge — deleted + non-deleted — so the dashboard
		// shows the full picture. For now we return live events only and let the
		// caller make a second request with IsDeleted=true if needed.
		// TODO: support a combined query when the dashboard requires it.
		filters.IsDeleted = false
	}

	return r.GetEvents(ctx, filters)
}