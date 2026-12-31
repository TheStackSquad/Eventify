// backend/pkg/services/event/event_errors.go
//
// Typed errors for the event service. The handlers turn them into the right HTTP answer (400, 404, 409, 412);
// anything else is a 500 with no detail in the response body (the detail stays in the log).

package event

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"

	"github.com/eventify/backend/pkg/utils"
	"github.com/lib/pq"
)

func joinFields(fields map[string]string) string {
	keys := make([]string, 0, len(fields))
	for k := range fields {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		parts = append(parts, fmt.Sprintf("%s: %s", k, fields[k]))
	}
	return strings.Join(parts, "; ")
}

// InvalidFieldsError says a request failed validation. Fields maps a JSON path (eventTitle, ticketTiers[0].tierName)
// to a plain-English problem. Every problem is listed at once so the client can show them together.
type InvalidFieldsError struct {
	Fields map[string]string
}

func (e *InvalidFieldsError) Error() string { return "invalid fields: " + joinFields(e.Fields) }

// FieldLockedError says the request tries to change something that is locked because tickets are sold or reserved (a 409).
type FieldLockedError struct {
	Fields map[string]string
}

func (e *FieldLockedError) Error() string { return "field locked: " + joinFields(e.Fields) }

// TierHasSalesError says a ticket tier that has sales or orders cannot be removed (a 409).
type TierHasSalesError struct {
	TierName string
}

func (e *TierHasSalesError) Error() string { return "ticket tier has sales: " + e.TierName }

// VersionConflictError says the event changed since the client read it (a 412). Current is the version now.
type VersionConflictError struct {
	Current int32
}

func (e *VersionConflictError) Error() string {
	return fmt.Sprintf("version conflict: the event is at version %d", e.Current)
}

// EventNotFoundError covers three cases that must look identical to the caller: the event does not exist, it was deleted,
// or it belongs to someone else. All three are a 404, so a stranger learns nothing about an event.
type EventNotFoundError struct {
	Cause error
}

func (e *EventNotFoundError) Error() string {
	if e.Cause != nil {
		return "event not found: " + e.Cause.Error()
	}
	return "event not found"
}

func (e *EventNotFoundError) Unwrap() error { return e.Cause }

// EventHasSalesError says the event has paid or reserved tickets and cannot be deleted (a 409).
type EventHasSalesError struct{}

func (e *EventHasSalesError) Error() string {
	return "cannot delete event: tickets have already been sold"
}

// looksLikeNotFound recognizes the "no such row" answers the repository gives today: sql.ErrNoRows, an application error
// with status 404, or an error whose text says "not found".
func looksLikeNotFound(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, sql.ErrNoRows) {
		return true
	}
	var appErr *utils.AppError
	if errors.As(err, &appErr) && appErr.HTTPStatus() == http.StatusNotFound {
		return true
	}
	return strings.Contains(strings.ToLower(err.Error()), "not found")
}

// isForeignKeyViolation is true when the database refused a delete because other rows (orders) still point at the row.
func isForeignKeyViolation(err error) bool {
	var pqErr *pq.Error
	return errors.As(err, &pqErr) && pqErr.Code == "23503"
}

// isPriceLockTrigger is true when the price-protection trigger on ticket_tiers refused a price change.
func isPriceLockTrigger(err error) bool {
	return err != nil && strings.Contains(err.Error(), "cannot change price of a tier that has existing sales")
}

// wrapWriteError turns what the database can say while an event is being written into a typed error, or a plain wrapped
// error (a 500) when it is something unexpected.
func wrapWriteError(err error, doing string) error {
	switch {
	case isPriceLockTrigger(err):
		return &FieldLockedError{Fields: map[string]string{"tickets": "The price can't change once tickets are sold or reserved."}}
	case isForeignKeyViolation(err):
		return &TierHasSalesError{}
	case looksLikeNotFound(err):
		return &EventNotFoundError{Cause: err}
	}
	return fmt.Errorf("failed to %s: %w", doing, err)
}
