package event

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/eventify/backend/pkg/models"
	"github.com/google/uuid"
)

func TestUnchangedValuesAreNotCheckedAgain(t *testing.T) {
	// An older event: short description, an http image, a start date that has passed.
	old := goodPhysical()
	old.EventDescription = "short"
	old.EventImageURL = "http://old.example.com/a.jpg"
	old.StartDate = time.Now().Add(-48 * time.Hour)
	old.EndDate = time.Now().Add(-47 * time.Hour)
	merged := *old

	// the whole form sent back unchanged (what the current frontend does on every save)
	same := &EventUpdateDTO{EventTitle: &old.EventTitle, EventDescription: &old.EventDescription, EventImageURL: &old.EventImageURL,
		StartDate: &old.StartDate, EndDate: &old.EndDate, VenueName: old.VenueName, City: old.City, State: old.State}
	if p := updateFieldErrors(&merged, old, same, nil); len(p) != 0 {
		t.Fatalf("values sent back unchanged are not checked again, got %v", p)
	}

	// a rename alone
	title := "A new title"
	merged = *old
	merged.EventTitle = title
	if p := updateFieldErrors(&merged, old, &EventUpdateDTO{EventTitle: &title}, nil); len(p) != 0 {
		t.Fatalf("a rename must not trip over values the request leaves alone, got %v", p)
	}

	// a description that really changes is checked, and is reported under the request's own name
	short := "tiny"
	merged = *old
	merged.EventDescription = short
	p := updateFieldErrors(&merged, old, &EventUpdateDTO{EventDescription: &short}, nil)
	if _, ok := p["description"]; !ok || len(p) != 1 {
		t.Fatalf("a changed description is checked, got %v", p)
	}
}

func TestUpdateDatesAndType(t *testing.T) {
	e := goodPhysical()
	past := time.Now().Add(-time.Hour)
	merged := *e
	merged.StartDate, merged.EndDate = past, past.Add(time.Hour) // the merged event, as it is once the request is applied
	if p := updateFieldErrors(&merged, e, &EventUpdateDTO{StartDate: &past}, nil); p["startDate"] == "" {
		t.Errorf("a start date moved into the past is refused, got %v", p)
	}

	end := e.StartDate.Add(-time.Hour)
	merged = *e
	merged.EndDate = end
	if p := updateFieldErrors(&merged, e, &EventUpdateDTO{EndDate: &end}, nil); p["endDate"] == "" {
		t.Errorf("an end date before the start is refused, got %v", p)
	}

	// switching to virtual with no meeting link is refused even though the link was not "touched"
	virtual := models.TypeVirtual
	merged = *e
	merged.EventType = virtual
	if p := updateFieldErrors(&merged, e, &EventUpdateDTO{EventType: &virtual}, nil); p["meetingLink"] == "" {
		t.Errorf("a virtual event needs a meeting link, got %v", p)
	}
}

func TestUpdateTickets(t *testing.T) {
	e := goodPhysical()
	merged := *e
	empty := []models.TicketTier{}
	if p := updateFieldErrors(&merged, e, &EventUpdateDTO{Tickets: empty}, empty); p["tickets"] == "" {
		t.Errorf("an empty tier list is refused, got %v", p)
	}
	bad := []models.TicketTier{{Name: " ", Capacity: 0, PriceKobo: -1}}
	p := updateFieldErrors(&merged, e, &EventUpdateDTO{Tickets: bad}, bad)
	for _, want := range []string{"tickets[0].tierName", "tickets[0].quantity", "tickets[0].price"} {
		if _, ok := p[want]; !ok {
			t.Errorf("expected %s in %v", want, p)
		}
	}

	low := int32(10)
	merged.MaxAttendees = &low
	big := []models.TicketTier{{Name: "A", Capacity: 50, PriceKobo: 100}}
	if p := updateFieldErrors(&merged, e, &EventUpdateDTO{Tickets: big}, big); p["maxAttendees"] == "" {
		t.Errorf("tiers holding more than maxAttendees are refused, got %v", p)
	}
}

func TestUnchangedTiersAreNotCheckedAgain(t *testing.T) {
	id1, id2 := uuid.New(), uuid.New()
	e := goodPhysical()
	long := strings.Repeat("d", TierDescriptionMax+10) // an old tier description over today's limit
	e.TicketTiers = []models.TicketTier{
		{ID: id1, Name: "General", PriceKobo: 500000, Capacity: 100, Description: &long},
		{ID: id2, Name: "general ", PriceKobo: 600000, Capacity: 10}, // an old duplicate name
	}
	merged := *e
	send := []models.TicketTier{
		{ID: id1, Name: "General", PriceKobo: 500000, Capacity: 100, Description: &long},
		{ID: id2, Name: "general ", PriceKobo: 600000, Capacity: 10},
	}
	if p := updateFieldErrors(&merged, e, &EventUpdateDTO{Tickets: send}, send); len(p) != 0 {
		t.Fatalf("tiers sent back unchanged are not checked again, got %v", p)
	}

	// changing one tier checks that tier only
	send[1].Capacity = 11
	p := updateFieldErrors(&merged, e, &EventUpdateDTO{Tickets: send}, send)
	if p["tickets[1].tierName"] == "" {
		t.Errorf("the changed tier is checked (its name repeats another), got %v", p)
	}
	if _, ok := p["tickets[0].description"]; ok {
		t.Errorf("the unchanged tier is left alone, got %v", p)
	}
}

func TestTierConflicts(t *testing.T) {
	a, b, c := uuid.New(), uuid.New(), uuid.New()
	rows := []lockedTier{
		{ID: a, Name: "General", PriceKobo: 500000, Capacity: 100, Sold: 10},
		{ID: b, Name: "VIP", PriceKobo: 1500000, Capacity: 20, Sold: 0},
	}
	same := []models.TicketTier{
		{ID: a, Name: "General", PriceKobo: 500000, Capacity: 100},
		{ID: b, Name: "VIP", PriceKobo: 1500000, Capacity: 20},
	}
	if err := tierConflicts(rows, same); err != nil {
		t.Fatalf("saving the same tiers is fine, got %v", err)
	}

	// a tier with no sales may change freely, and a new tier (no id) is fine
	free := []models.TicketTier{
		{ID: a, Name: "General", PriceKobo: 500000, Capacity: 150},
		{ID: b, Name: "VIP plus", PriceKobo: 2000000, Capacity: 5},
		{Name: "Late", PriceKobo: 100, Capacity: 5},
	}
	if err := tierConflicts(rows, free); err != nil {
		t.Fatalf("changes to an unsold tier and a new tier are fine, got %v", err)
	}

	var locked *FieldLockedError
	err := tierConflicts(rows, []models.TicketTier{{ID: a, Name: "Renamed", PriceKobo: 600000, Capacity: 5}, {ID: b, Name: "VIP", PriceKobo: 1500000, Capacity: 20}})
	if !errors.As(err, &locked) {
		t.Fatalf("price, name and capacity below sold on a tier with sales are locked, got %v", err)
	}
	for _, want := range []string{"tickets[0].price", "tickets[0].tierName", "tickets[0].quantity"} {
		if locked.Fields[want] == "" {
			t.Errorf("expected %s in %v", want, locked.Fields)
		}
	}

	var sales *TierHasSalesError
	if err := tierConflicts(rows, []models.TicketTier{{ID: b, Name: "VIP", PriceKobo: 1500000, Capacity: 20}}); !errors.As(err, &sales) || sales.TierName != "General" {
		t.Fatalf("removing a tier that has sales is refused, got %v", err)
	}

	var invalid *InvalidFieldsError
	if err := tierConflicts(rows, []models.TicketTier{{ID: c, Name: "Foreign", Capacity: 1}}); !errors.As(err, &invalid) || !strings.Contains(joinFields(invalid.Fields), "tickets[0].id") {
		t.Fatalf("a tier id from another event is refused, got %v", err)
	}
}

func TestWrapWriteError(t *testing.T) {
	var locked *FieldLockedError
	if !errors.As(wrapWriteError(errors.New("pq: cannot change price of a tier that has existing sales"), "x"), &locked) {
		t.Error("the price trigger becomes a locked field")
	}
	var gone *EventNotFoundError
	if !errors.As(wrapWriteError(errors.New("event not found or already deleted"), "x"), &gone) {
		t.Error("a missing row becomes a 404")
	}
	if err := wrapWriteError(errors.New("connection reset"), "update event record"); err == nil || !strings.Contains(err.Error(), "failed to update event record") {
		t.Errorf("anything else stays a plain wrapped error, got %v", err)
	}
}
