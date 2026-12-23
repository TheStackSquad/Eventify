// backend/pkg/services/event/event_validation.go

package event

import (
	"fmt"
	"strings"
	"time"

	"github.com/eventify/backend/pkg/models"
)

func blankText(s *string) bool { return s == nil || strings.TrimSpace(*s) == "" }

// eventFieldErrors checks the event itself and returns every problem found, keyed by JSON path.
func eventFieldErrors(event *models.Event) map[string]string {
	problems := map[string]string{}

	if strings.TrimSpace(event.EventTitle) == "" {
		problems["eventTitle"] = "Event title is required."
	}
	if strings.TrimSpace(event.EventDescription) == "" {
		problems["eventDescription"] = "Event description is required."
	}
	if event.StartDate.After(event.EndDate) {
		problems["endDate"] = "End date must not be before the start date."
	}
	if event.StartDate.Before(time.Now()) {
		problems["startDate"] = "Start date must be in the future."
	}

	switch event.EventType {
	case models.TypePhysical:
		if blankText(event.VenueName) {
			problems["venueName"] = "Venue name is required for physical events."
		}
		if blankText(event.City) {
			problems["city"] = "City is required for physical events."
		}
		if blankText(event.State) {
			problems["state"] = "State is required for physical events."
		}
	case models.TypeVirtual:
		if blankText(event.MeetingLink) {
			problems["meetingLink"] = "Meeting link is required for virtual events."
		}
	}
	return problems
}

// tierFieldErrors checks the ticket tiers. The request binding does not check them (the tiers are a slice and the binding
// has no "dive"), so this is where an empty name, a quantity of 0 or a negative price is caught.
func tierFieldErrors(tiers []models.TicketTier) map[string]string {
	problems := map[string]string{}
	if len(tiers) == 0 {
		problems["ticketTiers"] = "Add at least one ticket tier."
		return problems
	}
	for i, t := range tiers {
		if strings.TrimSpace(t.Name) == "" {
			problems[fmt.Sprintf("ticketTiers[%d].tierName", i)] = "Tier name is required."
		}
		if t.Capacity <= 0 {
			problems[fmt.Sprintf("ticketTiers[%d].quantity", i)] = "Quantity must be at least 1."
		}
		if t.PriceKobo < 0 {
			problems[fmt.Sprintf("ticketTiers[%d].price", i)] = "Price cannot be negative."
		}
	}
	return problems
}

func (s *eventService) validateEvent(event *models.Event) error {
	if problems := eventFieldErrors(event); len(problems) > 0 {
		return &InvalidFieldsError{Fields: problems}
	}
	return nil
}
