package event

import (
	"database/sql"
	"errors"
	"testing"
	"time"

	"github.com/eventify/backend/pkg/models"
)

func strp(s string) *string { return &s }

func goodPhysical() *models.Event {
	return &models.Event{
		EventTitle: "Show", EventDescription: "A show", EventType: models.TypePhysical,
		VenueName: strp("Hall"), City: strp("Lagos"), State: strp("Lagos"),
		StartDate: time.Now().Add(48 * time.Hour), EndDate: time.Now().Add(50 * time.Hour),
	}
}

func TestEventFieldErrors(t *testing.T) {
	if p := eventFieldErrors(goodPhysical()); len(p) != 0 {
		t.Fatalf("a good event has no problems, got %v", p)
	}

	cases := []struct {
		name  string
		edit  func(e *models.Event)
		field string
	}{
		{"blank title", func(e *models.Event) { e.EventTitle = "   " }, "eventTitle"},
		{"blank description", func(e *models.Event) { e.EventDescription = "" }, "eventDescription"},
		{"past start", func(e *models.Event) { e.StartDate = time.Now().Add(-time.Hour); e.EndDate = time.Now().Add(time.Hour) }, "startDate"},
		{"end before start", func(e *models.Event) { e.EndDate = e.StartDate.Add(-time.Hour) }, "endDate"},
		{"physical without venue", func(e *models.Event) { e.VenueName = nil }, "venueName"},
		{"physical without city", func(e *models.Event) { e.City = strp(" ") }, "city"},
		{"physical without state", func(e *models.Event) { e.State = nil }, "state"},
		{"virtual without link", func(e *models.Event) { e.EventType = models.TypeVirtual; e.MeetingLink = nil }, "meetingLink"},
	}
	for _, c := range cases {
		e := goodPhysical()
		c.edit(e)
		if _, ok := eventFieldErrors(e)[c.field]; !ok {
			t.Errorf("%s: expected a problem on %q", c.name, c.field)
		}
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
	}
	p := tierFieldErrors(tiers)
	for _, want := range []string{"ticketTiers[1].tierName", "ticketTiers[2].quantity", "ticketTiers[3].price"} {
		if _, ok := p[want]; !ok {
			t.Errorf("expected a problem on %s, got %v", want, p)
		}
	}
	if _, ok := p["ticketTiers[0].price"]; ok {
		t.Error("a free tier (price 0) is allowed")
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
