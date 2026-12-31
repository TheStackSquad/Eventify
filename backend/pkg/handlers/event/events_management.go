// backend/pkg/handlers/event/events_management.go

package event

import (
	"context"
	"fmt"
	"errors"
	"math"
	"net/http"
	"time"


	//"github.com/eventify/backend/pkg/models"
	serviceevent "github.com/eventify/backend/pkg/services/event"

	"github.com/gin-gonic/gin"
	"github.com/rs/zerolog/log"
)

// ============================================================================
// EVENT MANAGEMENT HANDLERS (Organizer Dashboard)
// ============================================================================

func (h *EventHandler) GetUserEvents(c *gin.Context) {
	organizerID, err := extractUserID(c)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"message": "Authentication required"})
		return
	}
 
	includeDeleted := c.Query("includeDeleted") == "true"
 
	log.Debug().
		Str("organizer_id", organizerID.String()).
		Bool("include_deleted", includeDeleted).
		Msg("Fetching user events")
 
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
 
	result, err := h.eventService.GetEventsByOrganizer(ctx, organizerID, includeDeleted)
	if err != nil {
		log.Error().Err(err).Msg("Failed to fetch user events")
		c.JSON(http.StatusInternalServerError, gin.H{"message": "Failed to fetch events"})
		return
	}
 
	c.JSON(http.StatusOK, gin.H{
		"events": result.Events,
		"total":  result.Total,
	})
}
 

func (h *EventHandler) GetEventByID(c *gin.Context) {
	// 1. Extract organizer ID
	organizerID, err := extractUserID(c)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"message": "Authentication required"})
		return
	}
	
	// 2. Parse event ID
	eventID, err := parseEventID(c)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"message": "Invalid event ID"})
		return
	}
	
	log.Debug().
		Str("event_id", eventID.String()).
		Str("organizer_id", organizerID.String()).
		Msg("Fetching protected event")
	
	// 3. Call service
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	
	event, err := h.eventService.GetEventByID(ctx, eventID, &organizerID)
	if err != nil {
		log.Error().Err(err).Msg("Failed to fetch event")
		c.JSON(http.StatusNotFound, gin.H{"message": "Event not found"})
		return
	}
	
	// 4. Verify ownership
	if event.OrganizerID != organizerID {
		// E2: a non-owner learns nothing about the event (contract: 404)
		c.JSON(http.StatusNotFound, gin.H{"message": "Event not found"})
		return
	}
	
	// 5. Success response
	c.JSON(http.StatusOK, event)
}

func (h *EventHandler) UpdateEvent(c *gin.Context) {
	// E2: the organizer is the logged-in user (this was a hardcoded id)
	organizerID, err := extractUserID(c)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"message": "Authentication required"})
		return
	}

	eventID, err := parseEventID(c)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"message": "Invalid event ID"})
		return
	}

	// The version the client last read. PATCH must send it. PUT may leave it out until M3; then the update is last-write-wins.
	expected, err := parseIfMatch(c.GetHeader("If-Match"))
	if err != nil {
		writeEventError(c, http.StatusBadRequest, "INVALID_INPUT", "Invalid request data", map[string]string{"ifMatch": "Send the event's version number in the If-Match header."})
		return
	}
	if expected == nil && c.Request.Method == http.MethodPatch {
		writeEventError(c, http.StatusPreconditionRequired, "VERSION_REQUIRED", "Send the event's version in the If-Match header.", nil)
		return
	}

	var updates serviceevent.EventUpdateDTO
	if err := c.ShouldBindJSON(&updates); err != nil {
		writeEventError(c, http.StatusBadRequest, "INVALID_INPUT", "Invalid update data", bindingFieldErrors(err))
		return
	}
	updates.ExpectedVersion = expected

	// Naira to kobo by rounding (a float cannot be truncated: 19.99 * 100 is 1998.9999999999998).
	for i := range updates.Tickets {
		updates.Tickets[i].PriceKobo = int64(math.Round(updates.Tickets[i].Price * 100))
		// E1: the counters are owned by the database; ignore anything the client sent
		updates.Tickets[i].Sold = 0
		updates.Tickets[i].Available = 0
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()

	updatedEvent, err := h.eventService.UpdateEvent(ctx, eventID, organizerID, &updates)
	if err != nil {
		log.Error().Err(err).Str("event_id", eventID.String()).Msg("Failed to update event")
		var conflict *serviceevent.VersionConflictError
		if errors.As(err, &conflict) {
			h.respondVersionConflict(c, eventID, organizerID, conflict.Current)
			return
		}
		respondEventError(c, err, "SAVE_FAILED", "Failed to update event")
		return
	}

	c.Header("ETag", fmt.Sprintf(`"%d"`, updatedEvent.Version))
	c.JSON(http.StatusOK, gin.H{
		"message": "Event updated successfully",
		"event":   updatedEvent,
	})
}

func (h *EventHandler) DeleteEvent(c *gin.Context) {
	// 1. Extract organizer ID
	organizerID, err := extractUserID(c)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"message": "Authentication required"})
		return
	}
	
	// 2. Parse event ID
	eventID, err := parseEventID(c)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"message": "Invalid event ID"})
		return
	}
	
	log.Debug().
		Str("event_id", eventID.String()).
		Str("organizer_id", organizerID.String()).
		Msg("Deleting event")
	
	// 3. Call service
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	
	err = h.eventService.SoftDeleteEvent(ctx, eventID, organizerID)
	if err != nil {
		log.Error().Err(err).Msg("Failed to delete event")
		
		respondEventError(c, err, "DELETE_FAILED", "Failed to delete event")
		return
	}
	
	// 4. Success response
	c.JSON(http.StatusOK, gin.H{
		"message": "Event deleted successfully",
		"eventId": eventID.String(),
	})
}

func (h *EventHandler) GetEventAnalytics(c *gin.Context) {
	// 1. Extract organizer ID
	organizerID, err := extractUserID(c)
	if err != nil {
		c.JSON(http.StatusUnauthorized, gin.H{"message": "Authentication required"})
		return
	}
	
	// 2. Parse event ID
	eventID, err := parseEventID(c)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"message": "Invalid event ID"})
		return
	}
	
	log.Debug().
		Str("event_id", eventID.String()).
		Str("organizer_id", organizerID.String()).
		Msg("Fetching event analytics")
	
	// 3. Call service
	ctx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
	defer cancel()
	
	analytics, err := h.eventService.GetEventAnalytics(ctx, eventID, organizerID)
	if err != nil {
		log.Error().Err(err).Msg("Failed to fetch analytics")
		
		respondEventError(c, err, "LOAD_FAILED", "Failed to fetch analytics")
		return
	}
	
	// 4. Success response
	c.JSON(http.StatusOK, analytics)
}
