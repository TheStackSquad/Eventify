// backend/pkg/services/event/event_errors.go
//
// Typed errors for the event service. The handlers turn them into the right HTTP answer (400, 404, 409);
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
)

// InvalidFieldsError says a request failed validation. Fields maps a JSON path (eventTitle, ticketTiers[0].tierName)
// to a plain-English problem. Every problem is listed at once so the client can show them together.
type InvalidFieldsError struct {
	Fields map[string]string
}

func (e *InvalidFieldsError) Error() string {
	keys := make([]string, 0, len(e.Fields))
	for k := range e.Fields {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, k := range keys {
		parts = append(parts, fmt.Sprintf("%s: %s", k, e.Fields[k]))
	}
	return "invalid fields: " + strings.Join(parts, "; ")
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
