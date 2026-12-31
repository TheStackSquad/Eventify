package event

import (
	"database/sql"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/eventify/backend/pkg/models"
)

func strp(s string) *string { return &s }

func goodPhysical() *models.Event {
	return &models.Event{
		EventTitle: "Show", EventDescription: "A great night out", EventType: models.TypePhysical,
		EventImageURL: "https://example.com/a.jpg",
		VenueName:     strp("Hall"), City: strp("Lagos"), State: strp("Lagos"),
		StartDate: time.Now().Add(48 * time.Hour), EndDate: time.Now().Add(50 * time.Hour),
	}
}

func goodTiers() []models.TicketTier {
	return []models.TicketTier{{Name: "General", PriceKobo: 500000, Capacity: 100}, {Name: "VIP", PriceKobo: 1500000, Capacity: 20}}
}

func TestGoodEventHasNoProblems(t *testing.T) {
	if p := createFieldErrors(goodPhysical(), goodTiers()); len(p) != 0 {
		t.Fatalf("a good event has no problems, got %v", p)
	}
}

func TestEventFieldErrors(t *testing.T) {
	cases := []struct {
		name  string
		edit  func(e *models.Event)
		field string
	}{
		{"blank title", func(e *models.Event) { e.EventTitle = "   " }, "eventTitle"},
		{"short title", func(e *models.Event) { e.EventTitle = "ab" }, "eventTitle"},
		{"long title", func(e *models.Event) { e.EventTitle = strings.Repeat("x", TitleMax+1) }, "eventTitle"},
		{"short description", func(e *models.Event) { e.EventDescription = "too short" }, "eventDescription"},
		{"long description", func(e *models.Event) { e.EventDescription = strings.Repeat("d", DescriptionMax+1) }, "eventDescription"},
		{"no image", func(e *models.Event) { e.EventImageURL = "" }, "eventImage"},
		{"http image", func(e *models.Event) { e.EventImageURL = "http://example.com/a.jpg" }, "eventImage"},
		{"javascript image", func(e *models.Event) { e.EventImageURL = "javascript:alert(1)" }, "eventImage"},
		{"long image", func(e *models.Event) { e.EventImageURL = "https://example.com/" + strings.Repeat("a", 260) }, "eventImage"},
		{"past start", func(e *models.Event) { e.StartDate = time.Now().Add(-time.Hour); e.EndDate = time.Now().Add(time.Hour) }, "startDate"},
		{"end before start", func(e *models.Event) { e.EndDate = e.StartDate.Add(-time.Hour) }, "endDate"},
		{"too long an event", func(e *models.Event) { e.EndDate = e.StartDate.Add(91 * 24 * time.Hour) }, "endDate"},
		{"physical without venue", func(e *models.Event) { e.VenueName = nil }, "venueName"},
		{"physical without city", func(e *models.Event) { e.City = strp(" ") }, "city"},
		{"physical without state", func(e *models.Event) { e.State = nil }, "state"},
		{"virtual without link", func(e *models.Event) { e.EventType = models.TypeVirtual; e.MeetingLink = nil }, "meetingLink"},
		{"virtual with http link", func(e *models.Event) { e.EventType = models.TypeVirtual; e.MeetingLink = strp("http://zoom.us/j/1") }, "meetingLink"},
		{"attendees zero", func(e *models.Event) { z := int32(0); e.MaxAttendees = &z }, "maxAttendees"},
		{"too many tags", func(e *models.Event) {
			e.Tags = make([]string, TagsMax+1)
			for i := range e.Tags {
				e.Tags[i] = "t"
			}
		}, "tags"},
		{"empty tag", func(e *models.Event) { e.Tags = []string{"ok", " "} }, "tags[1]"},
	}
	for _, c := range cases {
		e := goodPhysical()
		c.edit(e)
		if _, ok := eventFieldErrors(e)[c.field]; !ok {
			t.Errorf("%s: expected a problem on %q, got %v", c.name, c.field, eventFieldErrors(e))
		}
	}
}

func TestLocalhostHttpImageIsAllowedForDevelopment(t *testing.T) {
	e := goodPhysical()
	e.EventImageURL = "http://localhost:3000/uploads/a.jpg"
	if p := eventFieldErrors(e); len(p) != 0 {
		t.Fatalf("local development images are allowed, got %v", p)
	}
}

func TestVirtualEventNeedsNoVenue(t *testing.T) {
	e := goodPhysical()
	e.EventType = models.TypeVirtual
	e.VenueName, e.City, e.State = nil, nil, nil
	e.MeetingLink = strp("https://zoom.us/j/1")
	if p := eventFieldErrors(e); len(p) != 0 {
		t.Fatalf("a virtual event with a link and no venue is valid, got %v", p)
	}
}

func TestAllProblemsAreReportedTogether(t *testing.T) {
	e := goodPhysical()
	e.EventTitle, e.VenueName = "", nil
	var invalid *InvalidFieldsError
	err := (&eventService{}).validateEvent(e)
	if !errors.As(err, &invalid) || len(invalid.Fields) != 2 {
		t.Fatalf("expected both problems at once, got %v", err)
	}
}

func TestTierFieldErrors(t *testing.T) {
	if p := tierFieldErrors(nil); p["ticketTiers"] == "" {
		t.Fatal("no tiers must be refused")
	}
	tiers := []models.TicketTier{
		{Name: "Free", PriceKobo: 0, Capacity: 10},
		{Name: "  ", PriceKobo: 100, Capacity: 10},
		{Name: "Zero", PriceKobo: 100, Capacity: 0},
		{Name: "Neg", PriceKobo: -1, Capacity: 5},
		{Name: strings.Repeat("n", TierNameMax+1), PriceKobo: 100, Capacity: 5},
		{Name: "Huge", PriceKobo: 100, Capacity: QuantityMax + 1},
		{Name: "Costly", PriceKobo: PriceMaxKobo + 1, Capacity: 5},
		{Name: "Wordy", PriceKobo: 100, Capacity: 5, Description: strp(strings.Repeat("d", TierDescriptionMax+1))},
	}
	p := tierFieldErrors(tiers)
	for _, want := range []string{
		"ticketTiers[1].tierName", "ticketTiers[2].quantity", "ticketTiers[3].price", "ticketTiers[4].tierName",
		"ticketTiers[5].quantity", "ticketTiers[6].price", "ticketTiers[7].description",
	} {
		if _, ok := p[want]; !ok {
			t.Errorf("expected a problem on %s, got %v", want, p)
		}
	}
	if _, ok := p["ticketTiers[0].price"]; ok {
		t.Error("a free tier (price 0) is allowed")
	}
}

func TestTierNamesMustBeDifferent(t *testing.T) {
	p := tierFieldErrors([]models.TicketTier{{Name: "General", Capacity: 1}, {Name: "  general ", Capacity: 1}, {Name: "VIP", Capacity: 1}})
	if _, ok := p["ticketTiers[1].tierName"]; !ok {
		t.Fatalf("a repeated name (ignoring case and spaces) must be refused, got %v", p)
	}
	if _, ok := p["ticketTiers[0].tierName"]; ok {
		t.Error("the first use of a name is fine")
	}
}

func TestTooManyTiersAndTooMuchCapacity(t *testing.T) {
	many := make([]models.TicketTier, TiersMax+1)
	for i := range many {
		many[i] = models.TicketTier{Name: "t", PriceKobo: 100, Capacity: 1}
	}
	if tierFieldErrors(many)["ticketTiers"] == "" {
		t.Error("more than the tier limit must be refused")
	}
	big := []models.TicketTier{{Name: "a", Capacity: QuantityMax}, {Name: "b", Capacity: 1}}
	if tierFieldErrors(big)["ticketTiers"] == "" {
		t.Error("more than the show capacity must be refused")
	}
}

func TestMaxAttendeesAgainstTierCapacity(t *testing.T) {
	e := goodPhysical()
	low := int32(100)
	e.MaxAttendees = &low // the tiers hold 120
	if createFieldErrors(e, goodTiers())["maxAttendees"] == "" {
		t.Error("maxAttendees below the tier total must be refused")
	}
	enough := int32(120)
	e.MaxAttendees = &enough
	if p := createFieldErrors(e, goodTiers()); len(p) != 0 {
		t.Errorf("maxAttendees equal to the tier total is fine, got %v", p)
	}
}

func TestLooksLikeNotFound(t *testing.T) {
	if !looksLikeNotFound(sql.ErrNoRows) {
		t.Error("sql.ErrNoRows must count")
	}
	if !looksLikeNotFound(errors.New("event not found: boom")) {
		t.Error("text saying not found must count")
	}
	if looksLikeNotFound(errors.New("connection refused")) {
		t.Error("a database outage is not a 404")
	}
	if looksLikeNotFound(nil) {
		t.Error("nil is not an error")
	}
}
