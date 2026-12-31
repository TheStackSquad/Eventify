// backend/pkg/services/event/event_update.go
//
// UpdateEvent, rewritten for milestone M2:
//   - the event row is locked first (FOR UPDATE), so two people saving at once are taken one after the other;
//   - the version the client read (If-Match) is compared under that lock: a stale one is a 412, never a silent overwrite;
//   - only values the request changes are validated, so an older event with an out-of-limit value can still be edited;
//   - tiers are checked against the locked tier rows: sales lock price, name and a lower quantity (409), removing a tier with
//     sales is a 409, an unknown tier id is a 400, and an empty tier list is a 400 instead of deleting every tier;
//   - a stranger, a deleted event and a missing event are all a 404.

package event

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/eventify/backend/pkg/models"
	"github.com/google/uuid"
)

// lockedTier is a ticket tier row read under lock, with the sales counter as it is right now.
type lockedTier struct {
	ID        uuid.UUID `db:"id"`
	Name      string    `db:"name"`
	PriceKobo int64     `db:"price_kobo"`
	Capacity  int32     `db:"capacity"`
	Sold      int32     `db:"sold"`
}

// changedString reports whether a value the request sends differs from what is stored.
func changedString(provided *string, current *string) bool {
	if provided == nil {
		return false
	}
	return current == nil || *provided != *current
}

func sameStrings(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// touchedFields lists the JSON names of the values this request CHANGES. A client that sends the whole form on every save
// (the current frontend does) is not "changing" the values it sends back unchanged, so they are not checked again.
func touchedFields(u *EventUpdateDTO, existing *models.Event) map[string]bool {
	t := map[string]bool{}
	mark := func(name string, changed bool) {
		if changed {
			t[name] = true
		}
	}
	str := func(s string) *string { return &s }
	mark("eventTitle", changedString(u.EventTitle, str(existing.EventTitle)))
	mark("eventDescription", changedString(u.EventDescription, str(existing.EventDescription)))
	mark("category", changedString(u.Category, str(existing.Category)))
	mark("eventType", u.EventType != nil && *u.EventType != existing.EventType)
	mark("eventImage", changedString(u.EventImageURL, str(existing.EventImageURL)))
	mark("venueName", changedString(u.VenueName, existing.VenueName))
	mark("venueAddress", changedString(u.VenueAddress, existing.VenueAddress))
	mark("city", changedString(u.City, existing.City))
	mark("state", changedString(u.State, existing.State))
	mark("country", changedString(u.Country, existing.Country))
	mark("virtualPlatform", changedString(u.VirtualPlatform, existing.VirtualPlatform))
	mark("meetingLink", changedString(u.MeetingLink, existing.MeetingLink))
	mark("startDate", u.StartDate != nil && !u.StartDate.Equal(existing.StartDate))
	mark("endDate", u.EndDate != nil && !u.EndDate.Equal(existing.EndDate))
	mark("maxAttendees", u.MaxAttendees != nil && (existing.MaxAttendees == nil || *u.MaxAttendees != *existing.MaxAttendees))
	mark("tags", u.Tags != nil && !sameStrings(*u.Tags, existing.Tags))
	return t
}

// changedTiers returns the positions (in the request's list) of tiers that are new or differ from the stored tier with that id,
// and whether the set as a whole changed (a tier added, changed or removed).
func changedTiers(incoming, existing []models.TicketTier) (map[int]bool, bool) {
	byID := make(map[uuid.UUID]models.TicketTier, len(existing))
	for _, t := range existing {
		byID[t.ID] = t
	}
	changed := map[int]bool{}
	for i, t := range incoming {
		cur, ok := byID[t.ID]
		switch {
		case t.ID == uuid.Nil || !ok:
			changed[i] = true
		case strings.TrimSpace(t.Name) != strings.TrimSpace(cur.Name), t.PriceKobo != cur.PriceKobo, t.Capacity != cur.Capacity,
			changedString(t.Description, cur.Description):
			changed[i] = true
		}
	}
	return changed, len(changed) > 0 || len(incoming) != len(existing)
}

var tierPathIndex = regexp.MustCompile(`^ticketTiers\[(\d+)\]`)

// keepProblem says whether a problem found in the merged event belongs to something the request changed. An older event may hold
// a value outside today's limits; it stays editable as long as the request does not touch that value.
func keepProblem(field string, touched map[string]bool) bool {
	switch {
	case field == "startDate":
		return touched["startDate"]
	case field == "endDate":
		return touched["startDate"] || touched["endDate"]
	case field == "venueName", field == "city", field == "state", field == "meetingLink":
		return touched[field] || touched["eventType"]
	case strings.HasPrefix(field, "tags"):
		return touched["tags"]
	}
	return touched[field]
}

// updateRequestNames maps the contract's names to the names the (legacy) update request uses, so an error points at the
// field the client actually sent.
func updateRequestName(field string) string {
	switch {
	case field == "eventDescription":
		return "description"
	case field == "eventImage":
		return "imageUrl"
	case strings.HasPrefix(field, "ticketTiers"):
		return "tickets" + strings.TrimPrefix(field, "ticketTiers")
	}
	return field
}

// updateFieldErrors checks an update: the merged event (only the values the request changes) and the tiers it sends
// (only the tiers that are new or changed). An older event or tier that holds a value outside today's limits stays editable.
func updateFieldErrors(merged, existing *models.Event, u *EventUpdateDTO, tiers []models.TicketTier) map[string]string {
	problems := map[string]string{}
	touched := touchedFields(u, existing)

	for field, problem := range eventFieldErrors(merged) {
		if keepProblem(field, touched) {
			problems[updateRequestName(field)] = problem
		}
	}

	tierSetChanged := false
	if u.Tickets != nil {
		if len(u.Tickets) == 0 {
			problems["tickets"] = "Send at least one ticket tier, or leave tickets out to keep the current ones."
		} else {
			var changed map[int]bool
			changed, tierSetChanged = changedTiers(u.Tickets, existing.TicketTiers)
			for field, problem := range tierFieldErrors(u.Tickets) {
				if m := tierPathIndex.FindStringSubmatch(field); m != nil {
					var idx int
					fmt.Sscanf(m[1], "%d", &idx)
					if !changed[idx] {
						continue
					}
				} else if !tierSetChanged {
					continue
				}
				problems[updateRequestName(field)] = problem
			}
		}
	}
	if touched["maxAttendees"] || tierSetChanged {
		for field, problem := range crossFieldErrors(merged, tiers) {
			problems[field] = problem
		}
	}
	return problems
}

// tierConflicts compares the tiers the request sends with the locked rows. Tiers without an id are new.
func tierConflicts(rows []lockedTier, incoming []models.TicketTier) error {
	byID := make(map[uuid.UUID]lockedTier, len(rows))
	for _, r := range rows {
		byID[r.ID] = r
	}
	seen := map[uuid.UUID]bool{}
	invalid := map[string]string{}
	locked := map[string]string{}

	for i, t := range incoming {
		if t.ID == uuid.Nil {
			continue
		}
		row, ok := byID[t.ID]
		if !ok {
			invalid[fmt.Sprintf("tickets[%d].id", i)] = "This tier does not belong to this event."
			continue
		}
		seen[t.ID] = true
		if row.Sold > 0 {
			if t.PriceKobo != row.PriceKobo {
				locked[fmt.Sprintf("tickets[%d].price", i)] = "The price can't change once tickets are sold or reserved."
			}
			if strings.TrimSpace(t.Name) != strings.TrimSpace(row.Name) {
				locked[fmt.Sprintf("tickets[%d].tierName", i)] = "The name can't change once tickets are sold or reserved."
			}
		}
		if t.Capacity < row.Sold {
			locked[fmt.Sprintf("tickets[%d].quantity", i)] = fmt.Sprintf("Quantity can't go below the %d tickets already sold or reserved.", row.Sold)
		}
	}
	if len(invalid) > 0 {
		return &InvalidFieldsError{Fields: invalid}
	}
	for _, r := range rows {
		if !seen[r.ID] && r.Sold > 0 {
			return &TierHasSalesError{TierName: r.Name}
		}
	}
	if len(locked) > 0 {
		return &FieldLockedError{Fields: locked}
	}
	return nil
}

// UpdateEvent applies an organizer's edit.
func (s *eventService) UpdateEvent(
	ctx context.Context,
	eventID, organizerID uuid.UUID,
	updates *EventUpdateDTO,
) (*models.Event, error) {
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return nil, fmt.Errorf("failed to start transaction: %w", err)
	}
	defer tx.Rollback()

	// 1. Lock the event row. Anyone else editing this event waits here, so what is read next cannot change under us.
	var head struct {
		OrganizerID uuid.UUID `db:"organizer_id"`
		IsDeleted   bool      `db:"is_deleted"`
		Version     int32     `db:"version"`
	}
	if err := tx.GetContext(ctx, &head, `SELECT organizer_id, is_deleted, version FROM events WHERE id = $1 FOR UPDATE`, eventID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, &EventNotFoundError{Cause: err}
		}
		return nil, fmt.Errorf("failed to lock event: %w", err)
	}

	// A stranger, a deleted event and a missing event look the same to the caller: all three are a 404.
	if head.OrganizerID != organizerID || head.IsDeleted {
		return nil, &EventNotFoundError{}
	}
	if updates.ExpectedVersion != nil && *updates.ExpectedVersion != head.Version {
		return nil, &VersionConflictError{Current: head.Version}
	}

	existing, err := s.eventRepo.GetEventByID(ctx, eventID, nil)
	if err != nil {
		if looksLikeNotFound(err) {
			return nil, &EventNotFoundError{Cause: err}
		}
		return nil, fmt.Errorf("failed to load event: %w", err)
	}

	// 2. Validate what the request changes, on a copy, before anything is written.
	merged := *existing
	merged.Version = head.Version
	s.applyUpdatesToModel(&merged, updates)
	merged.UpdatedAt = time.Now()

	tiers := existing.TicketTiers
	if updates.Tickets != nil {
		tiers = updates.Tickets
	}
	if problems := updateFieldErrors(&merged, existing, updates, tiers); len(problems) > 0 {
		return nil, &InvalidFieldsError{Fields: problems}
	}

	// 3. Check the tiers against the rows as they are right now (locked), not as they were when the page was loaded.
	if updates.Tickets != nil {
		var rows []lockedTier
		if err := tx.SelectContext(ctx, &rows, `SELECT id, name, price_kobo, capacity, sold FROM ticket_tiers WHERE event_id = $1 FOR UPDATE`, eventID); err != nil {
			return nil, fmt.Errorf("failed to lock ticket tiers: %w", err)
		}
		if err := tierConflicts(rows, updates.Tickets); err != nil {
			return nil, err
		}
	}

	// 4. Write.
	if err := s.eventRepo.UpdateEvent(ctx, tx, &merged); err != nil {
		return nil, wrapWriteError(err, "update event record")
	}
	if updates.Tickets != nil {
		if err := s.eventRepo.SyncTicketTiers(ctx, tx, eventID, updates.Tickets); err != nil {
			return nil, wrapWriteError(err, "sync ticket tiers")
		}
	}
	if err := tx.Commit(); err != nil {
		return nil, fmt.Errorf("failed to commit update: %w", err)
	}

	return s.eventRepo.GetEventByID(ctx, eventID, nil)
}
