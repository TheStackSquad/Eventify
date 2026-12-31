// backend/pkg/services/event/event_crud.go

package event

import (
	"context"
	"fmt"
	"time"

	"github.com/eventify/backend/pkg/models"
	repoevent "github.com/eventify/backend/pkg/repository/event"
	"github.com/eventify/backend/pkg/utils"
	"github.com/google/uuid"
	"github.com/rs/zerolog/log"
)
// CreateEvent creates a new event with associated ticket tiers
func (s *eventService) CreateEvent(
	ctx context.Context,
	event *models.Event,
	tiers []models.TicketTier,
) error {
	log.Info().
		Str("organizer_id", event.OrganizerID.String()).
		Msg("Service: Starting CreateEvent process")

	// Every problem is collected so the client can show them all at once; nothing is written until the request is valid.
	problems := createFieldErrors(event, tiers)
	if len(problems) > 0 {
		return &InvalidFieldsError{Fields: problems}
	}


	// Generate slug from title
	event.EventSlug = models.ToNullString(newEventSlug(event.EventTitle))


	// Begin transaction
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return fmt.Errorf("failed to start transaction: %w", err)
	}
	defer func() {
		if r := recover(); r != nil {
			log.Error().Interface("panic", r).Msg("Service: PANIC. Rolling back.")
			_ = tx.Rollback() // Explicitly discard rollback error
		}
	}()

	// Prepare event data
	now := time.Now()
	event.ID = uuid.New()
	event.CreatedAt = now
	event.UpdatedAt = now

	// Create event
	confirmedEventID, err := s.eventRepo.CreateEvent(ctx, tx, event)
	if err != nil {
		_ = tx.Rollback() // Explicitly discard rollback error
		return fmt.Errorf("failed to insert event: %w", err)
	}

	// Prepare ticket tiers
	for i := range tiers {
		tiers[i].EventID = confirmedEventID
		tiers[i].ID = uuid.New()
		tiers[i].Sold = 0
		tiers[i].Available = tiers[i].Capacity
		tiers[i].CreatedAt = now
		tiers[i].UpdatedAt = now
	}

	// Create ticket tiers
	if err := s.eventRepo.CreateTicketTiers(ctx, tx, confirmedEventID, tiers); err != nil {
		_ = tx.Rollback() // Explicitly discard rollback error
		return fmt.Errorf("failed to insert tiers: %w", err)
	}

	// Commit transaction
	if err = tx.Commit(); err != nil {
		return fmt.Errorf("failed to commit transaction: %w", err)
	}

	return nil
}

// GetEventByID retrieves an event by its ID
func (s *eventService) GetEventByID(
	ctx context.Context,
	eventID uuid.UUID,
	userID *uuid.UUID,
) (*models.Event, error) {
	log.Printf("🚀 [eventService.GetEventByID] Fetching event %s for user %v", 
		eventID, userID)
	
	// Get event from repository
	event, err := s.eventRepo.GetEventByID(ctx, eventID, userID)
	if err != nil {
		log.Printf("❌ [eventService.GetEventByID] Error fetching event: %v", err)
		return nil, err
	}
	
	// Verify price conversion in service layer
	log.Printf("🔍 [eventService.GetEventByID] Verifying ticket prices:")
	
	if len(event.TicketTiers) == 0 {
		log.Printf("   No ticket tiers found")
	} else {
		for i, ticket := range event.TicketTiers {
			log.Printf("   Ticket %d: %s", i+1, ticket.Name)
			log.Printf("     Price field (should be Naira): %.2f", ticket.Price)
			
			// Verify it's not a kobo value
			if ticket.Price > 1000 {
				log.Printf("     ⚠️ WARNING: Price %.2f seems high - might still be in kobo", ticket.Price)
				log.Printf("     Expected: Less than 1000 for most events (e.g., 5000 for ₦5,000)")
			} else {
				log.Printf("     ✅ Price looks correct (in Naira)")
			}
			
			// Format for display
			if ticket.Price == 0 {
				log.Printf("     Formatted: FREE")
			} else {
				log.Printf("     Formatted: ₦%.2f", ticket.Price)
			}
		}
	}
	
	log.Printf("✅ [eventService.GetEventByID] Event %s successfully retrieved", eventID)
	log.Printf("   Total tickets: %d", len(event.TicketTiers))
	log.Printf("   Sample API response would have:")
	log.Printf("     'price': %.2f (type: %T)", 
		func() float64 {
			if len(event.TicketTiers) > 0 {
				return event.TicketTiers[0].Price
			}
			return 0
		}(),
		func() interface{} {
			if len(event.TicketTiers) > 0 {
				return event.TicketTiers[0].Price
			}
			return float64(0)
		}())
	
	return event, nil
}

// GetAllEvents retrieves all public events with filters
func (s *eventService) GetAllEvents(
	ctx context.Context,
	filters repoevent.EventFilters,
) (*repoevent.EventQueryResult, error) {
	filters.IsDeleted = false
	return s.eventRepo.GetEvents(ctx, filters)
}
 

// GetEventsByOrganizer retrieves events for a specific organizer
func (s *eventService) GetEventsByOrganizer(
	ctx context.Context,
	organizerID uuid.UUID,
	includeDeleted bool,
) (*repoevent.EventQueryResult, error) {
	return s.eventRepo.GetEventsByOrganizer(ctx, organizerID, includeDeleted)
}

// UpdateEvent lives in event_update.go.

// SoftDeleteEvent marks an event as deleted if no tickets have been sold
func (s *eventService) SoftDeleteEvent(
	ctx context.Context,
	eventID, organizerID uuid.UUID,
) error {
	// Get existing event with tiers
	existing, err := s.eventRepo.GetEventByID(ctx, eventID, nil)
	if err != nil {
		if looksLikeNotFound(err) {
			return &EventNotFoundError{Cause: err}
		}
		return fmt.Errorf("failed to load event: %w", err)
	}

	// A stranger, a deleted event (a second delete) and a missing event are all a 404.
	if existing.OrganizerID != organizerID || existing.IsDeleted {
		return &EventNotFoundError{}
	}

	// Check for active ticket sales
	for _, tier := range existing.TicketTiers {
		if tier.Sold > 0 {
			log.Warn().
				Str("event_id", eventID.String()).
				Int32("sold_count", tier.Sold).
				Msg("Service: Blocked deletion of event with active sales")
			return &EventHasSalesError{}
		}
	}

	// Delegate deletion to repository
	if err := s.eventRepo.SoftDeleteEvent(ctx, eventID); err != nil {
		return fmt.Errorf("failed to delete event: %w", err)
	}

	log.Info().Str("event_id", eventID.String()).Msg("Service: Event soft-deleted successfully")
	return nil
}

// applyUpdatesToModel maps DTO patches to the Event model
func (s *eventService) applyUpdatesToModel(m *models.Event, u *EventUpdateDTO) *models.Event {
    // 1. Logic for Fields that trigger Side Effects
    if u.EventTitle != nil {
        m.EventTitle = *u.EventTitle
        // The slug is created once, at creation, and never regenerated, so shared links keep working.
    }

    // 2. Logic for Standard Pointers (Direct Assignment)
    if u.EventDescription != nil { m.EventDescription = *u.EventDescription }
    if u.Category != nil { m.Category = *u.Category }
    if u.EventType != nil { m.EventType = *u.EventType }
    if u.EventImageURL != nil { m.EventImageURL = *u.EventImageURL }
    
    // These match the *string type in your models.Event
    if u.VenueName != nil { m.VenueName = u.VenueName }
    if u.VenueAddress != nil { m.VenueAddress = u.VenueAddress }
    if u.City != nil { m.City = u.City }
    if u.State != nil { m.State = u.State }
    if u.Country != nil { m.Country = u.Country }
    
    if u.VirtualPlatform != nil { m.VirtualPlatform = u.VirtualPlatform }
    if u.MeetingLink != nil { m.MeetingLink = u.MeetingLink }

    // 3. Logic for Value Types
    if u.StartDate != nil { m.StartDate = *u.StartDate }
    if u.EndDate != nil { m.EndDate = *u.EndDate }
    if u.MaxAttendees != nil { m.MaxAttendees = u.MaxAttendees }

    // 4. Logic for Slices (Dereferencing the DTO pointer)
    if u.Tags != nil {
        m.Tags = *u.Tags
    }
	// ADD THIS: 4. Logic for Ticket Tiers
    if u.Tickets != nil {
        m.TicketTiers = u.Tickets
    }

    if u.Tags != nil {
        m.Tags = *u.Tags
    }

    return m
}

// newEventSlug makes the slug once, at creation: the title's slug plus a random 6-character suffix, so two events with the
// same title never collide. It is never regenerated when the title changes, so shared links keep working.
func newEventSlug(title string) string {
	base := utils.GenerateSlug(title)
	if base == "" {
		base = "event"
	}
	if len(base) > 240 {
		base = base[:240]
	}
	return fmt.Sprintf("%s-%s", base, uuid.New().String()[:6])
}
