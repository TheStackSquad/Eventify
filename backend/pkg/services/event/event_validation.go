// backend/pkg/services/event/event_validation.go

package event

import (
	"fmt"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/eventify/backend/pkg/models"
)

func blankText(s *string) bool { return s == nil || strings.TrimSpace(*s) == "" }

func runeLen(s string) int { return utf8.RuneCountInString(strings.TrimSpace(s)) }

func tooLong(s *string, max int) bool { return s != nil && runeLen(*s) > max }

// webAddressProblem checks an address a person will open (cover image, meeting link): a full https address within the length
// limit. For local development only, http://localhost and http://127.0.0.1 are accepted too.
func webAddressProblem(label, raw string, max int) string {
	raw = strings.TrimSpace(raw)
	if utf8.RuneCountInString(raw) > max {
		return fmt.Sprintf("%s can be at most %d characters.", label, max)
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return fmt.Sprintf("%s must be a full web address starting with https://.", label)
	}
	if u.Scheme == "https" {
		return ""
	}
	if u.Scheme == "http" && (u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1") {
		return ""
	}
	return fmt.Sprintf("%s must be a full web address starting with https://.", label)
}

func lengthProblem(label string, value string, min, max int) string {
	n := runeLen(value)
	switch {
	case n < min && min == 1:
		return fmt.Sprintf("%s is required.", label)
	case n < min:
		return fmt.Sprintf("%s must be at least %d characters.", label, min)
	case n > max:
		return fmt.Sprintf("%s can be at most %d characters.", label, max)
	}
	return ""
}

// eventFieldErrors checks the event itself and returns every problem found, keyed by JSON path.
func eventFieldErrors(event *models.Event) map[string]string {
	problems := map[string]string{}
	add := func(field, problem string) {
		if problem != "" {
			problems[field] = problem
		}
	}

	add("eventTitle", lengthProblem("Event title", event.EventTitle, TitleMin, TitleMax))
	add("eventDescription", lengthProblem("Event description", event.EventDescription, DescriptionMin, DescriptionMax))
	if runeLen(event.Category) > CategoryMax {
		problems["category"] = fmt.Sprintf("Category can be at most %d characters.", CategoryMax)
	}
	if strings.TrimSpace(event.EventImageURL) == "" {
		problems["eventImage"] = "A cover image is required."
	} else {
		add("eventImage", webAddressProblem("The cover image address", event.EventImageURL, ImageURLMax))
	}

	if event.StartDate.After(event.EndDate) {
		problems["endDate"] = "End date must not be before the start date."
	} else if event.EndDate.Sub(event.StartDate) > time.Duration(MaxDurationDays)*24*time.Hour {
		problems["endDate"] = fmt.Sprintf("An event can run for at most %d days.", MaxDurationDays)
	}
	if event.StartDate.Before(time.Now()) {
		problems["startDate"] = "Start date must be in the future."
	}

	if tooLong(event.VenueName, VenueNameMax) {
		problems["venueName"] = fmt.Sprintf("Venue name can be at most %d characters.", VenueNameMax)
	}
	if tooLong(event.VenueAddress, VenueAddressMax) {
		problems["venueAddress"] = fmt.Sprintf("Venue address can be at most %d characters.", VenueAddressMax)
	}
	if tooLong(event.City, CityMax) {
		problems["city"] = fmt.Sprintf("City can be at most %d characters.", CityMax)
	}
	if tooLong(event.State, StateMax) {
		problems["state"] = fmt.Sprintf("State can be at most %d characters.", StateMax)
	}
	if tooLong(event.Country, CountryMax) {
		problems["country"] = fmt.Sprintf("Country can be at most %d characters.", CountryMax)
	}
	if tooLong(event.VirtualPlatform, VirtualPlatformMax) {
		problems["virtualPlatform"] = fmt.Sprintf("Platform name can be at most %d characters.", VirtualPlatformMax)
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
		} else {
			add("meetingLink", webAddressProblem("The meeting link", *event.MeetingLink, MeetingLinkMax))
		}
	}

	if event.MaxAttendees != nil && (*event.MaxAttendees < 1 || *event.MaxAttendees > MaxAttendeesMax) {
		problems["maxAttendees"] = fmt.Sprintf("Maximum attendees must be between 1 and %d.", MaxAttendeesMax)
	}

	if len(event.Tags) > TagsMax {
		problems["tags"] = fmt.Sprintf("Add at most %d tags.", TagsMax)
	} else {
		for i, tag := range event.Tags {
			if n := runeLen(tag); n < 1 || n > TagMax {
				problems[fmt.Sprintf("tags[%d]", i)] = fmt.Sprintf("A tag must be 1 to %d characters.", TagMax)
			}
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
	if len(tiers) > TiersMax {
		problems["ticketTiers"] = fmt.Sprintf("An event can have at most %d ticket tiers.", TiersMax)
	}

	total := int64(0)
	names := map[string]bool{}
	for i, t := range tiers {
		path := func(field string) string { return fmt.Sprintf("ticketTiers[%d].%s", i, field) }
		if p := lengthProblem("Tier name", t.Name, 1, TierNameMax); p != "" {
			problems[path("tierName")] = p
		} else {
			key := strings.ToLower(strings.TrimSpace(t.Name))
			if names[key] {
				problems[path("tierName")] = "Two tiers can't have the same name."
			}
			names[key] = true
		}
		if t.Description != nil && runeLen(*t.Description) > TierDescriptionMax {
			problems[path("description")] = fmt.Sprintf("Tier description can be at most %d characters.", TierDescriptionMax)
		}
		switch {
		case t.Capacity <= 0:
			problems[path("quantity")] = "Quantity must be at least 1."
		case t.Capacity > QuantityMax:
			problems[path("quantity")] = fmt.Sprintf("Quantity can be at most %d per tier.", QuantityMax)
		}
		switch {
		case t.PriceKobo < 0:
			problems[path("price")] = "Price cannot be negative."
		case t.PriceKobo > PriceMaxKobo:
			problems[path("price")] = "Price can be at most ₦5,000,000 per ticket."
		}
		total += int64(t.Capacity)
	}
	if total > ShowCapacityMax {
		if _, taken := problems["ticketTiers"]; !taken {
			problems["ticketTiers"] = fmt.Sprintf("All tiers together can hold at most %d tickets.", ShowCapacityMax)
		}
	}
	return problems
}

// crossFieldErrors checks what only makes sense with the event and its tiers together.
func crossFieldErrors(event *models.Event, tiers []models.TicketTier) map[string]string {
	problems := map[string]string{}
	if event.MaxAttendees != nil {
		total := int64(0)
		for _, t := range tiers {
			total += int64(t.Capacity)
		}
		if total > int64(*event.MaxAttendees) {
			problems["maxAttendees"] = "Maximum attendees can't be less than the total of all ticket quantities."
		}
	}
	return problems
}

// createFieldErrors is everything a new event is checked for, all problems at once.
func createFieldErrors(event *models.Event, tiers []models.TicketTier) map[string]string {
	problems := eventFieldErrors(event)
	for field, problem := range tierFieldErrors(tiers) {
		problems[field] = problem
	}
	for field, problem := range crossFieldErrors(event, tiers) {
		if _, taken := problems[field]; !taken {
			problems[field] = problem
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
