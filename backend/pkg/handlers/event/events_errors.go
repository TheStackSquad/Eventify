// backend/pkg/handlers/event/events_errors.go
//
// One place that turns an error from the event service into the HTTP answer:
//   { "code": "...", "message": "...", "errors": { "<json path>": "..." }, "requestId": "..." }
// The body never carries the internal error text (that stays in the log) and never an "error" key.

package event

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	serviceevent "github.com/eventify/backend/pkg/services/event"
	"github.com/eventify/backend/pkg/utils"
	"github.com/gin-gonic/gin"
	"github.com/go-playground/validator/v10"
	"github.com/google/uuid"
)

var requestIDPattern = regexp.MustCompile(`^[A-Za-z0-9._-]{1,64}$`)

// requestIDFor returns the caller's X-Request-Id when it is a safe short token, otherwise a new one, and sets it on the response.
func requestIDFor(c *gin.Context) string {
	id := c.GetHeader("X-Request-Id")
	if !requestIDPattern.MatchString(id) {
		id = uuid.NewString()
	}
	c.Header("X-Request-Id", id)
	return id
}

func writeEventError(c *gin.Context, status int, code, message string, fields map[string]string) {
	body := gin.H{"message": message, "requestId": requestIDFor(c)}
	if code != "" {
		body["code"] = code
	}
	if len(fields) > 0 {
		body["errors"] = fields
	}
	c.JSON(status, body)
}

// respondEventError answers a failed service call. fallbackCode and fallbackMessage describe the operation (for example
// SAVE_FAILED and "Failed to update event") and are used for an unexpected error, which is always a 500 with no detail.
func respondEventError(c *gin.Context, err error, fallbackCode, fallbackMessage string) {
	var invalid *serviceevent.InvalidFieldsError
	var gone *serviceevent.EventNotFoundError
	var sales *serviceevent.EventHasSalesError
	var locked *serviceevent.FieldLockedError
	var tierSales *serviceevent.TierHasSalesError
	var appErr *utils.AppError

	switch {
	case errors.As(err, &invalid):
		writeEventError(c, http.StatusBadRequest, "INVALID_INPUT", "Invalid request data", invalid.Fields)
	case errors.As(err, &gone):
		writeEventError(c, http.StatusNotFound, "EVENT_NOT_FOUND", "Event not found", nil)
	case errors.As(err, &sales):
		writeEventError(c, http.StatusConflict, "EVENT_HAS_SALES", "This event already has ticket sales, so it can't be deleted. Cancel it instead.", nil)
	case errors.As(err, &locked):
		writeEventError(c, http.StatusConflict, "FIELD_LOCKED", "Some of these changes aren't allowed because tickets are already sold or reserved.", locked.Fields)
	case errors.As(err, &tierSales):
		writeEventError(c, http.StatusConflict, "TIER_HAS_SALES", "A ticket tier that already has sales can't be removed.", nil)
	case errors.As(err, &appErr):
		// Existing behaviour: the status and message the application error carries (the code is added from the message).
		writeEventError(c, appErr.HTTPStatus(), "", appErr.Message, nil)
	default:
		writeEventError(c, http.StatusInternalServerError, fallbackCode, fallbackMessage, nil)
	}
}

// bindingJSONNames lists the request fields whose JSON name is not just the Go name with a lower-case first letter.
// The update request (EventUpdateDTO) still uses its older names, so it has its own list.
var bindingJSONNames = map[string]string{"EventImageURL": "eventImage"}
var updateBindingJSONNames = map[string]string{"EventImageURL": "imageUrl", "EventDescription": "description"}

// jsonPathFromNamespace turns "EventCreateRequest.TicketTiers[0].TierName" into "ticketTiers[0].tierName".
func jsonPathFromNamespace(ns string) string {
	parts := strings.Split(ns, ".")
	names := bindingJSONNames
	if len(parts) > 1 {
		if parts[0] == "EventUpdateDTO" {
			names = updateBindingJSONNames
		}
		parts = parts[1:] // drop the struct's own name
	}
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		name, index := part, ""
		if i := strings.Index(part, "["); i >= 0 {
			name, index = part[:i], part[i:]
		}
		if mapped, ok := names[name]; ok {
			name = mapped
		} else if name != "" {
			name = strings.ToLower(name[:1]) + name[1:]
		}
		out = append(out, name+index)
	}
	return strings.Join(out, ".")
}

func bindingMessage(fe validator.FieldError) string {
	switch fe.Tag() {
	case "required":
		return "This field is required."
	case "gte":
		return fmt.Sprintf("Must be %s or more.", fe.Param())
	case "gt":
		return fmt.Sprintf("Must be more than %s.", fe.Param())
	case "min":
		return fmt.Sprintf("Needs at least %s.", fe.Param())
	case "oneof":
		return fmt.Sprintf("Must be one of: %s.", strings.ReplaceAll(fe.Param(), " ", ", "))
	}
	return "This value is not valid."
}

// bindingFieldErrors turns a failed request binding into { "<json path>": "<plain English>" }. A body that is not valid JSON
// has no field to name, so it returns nil and the caller sends only the message.
func bindingFieldErrors(err error) map[string]string {
	var verrs validator.ValidationErrors
	if errors.As(err, &verrs) {
		out := make(map[string]string, len(verrs))
		for _, fe := range verrs {
			out[jsonPathFromNamespace(fe.Namespace())] = bindingMessage(fe)
		}
		return out
	}
	var typeErr *json.UnmarshalTypeError
	if errors.As(err, &typeErr) && typeErr.Field != "" {
		return map[string]string{typeErr.Field: "This value has the wrong type."}
	}
	return nil
}

// parseIfMatch reads the If-Match header: the event version the client last read, as 7 or "7" (a weak W/ prefix is tolerated).
// An empty header or * means "no version given" and returns nil.
func parseIfMatch(header string) (*int32, error) {
	h := strings.TrimSpace(header)
	if h == "" || h == "*" {
		return nil, nil
	}
	h = strings.Trim(strings.TrimPrefix(h, "W/"), `"`)
	n, err := strconv.ParseInt(h, 10, 32)
	if err != nil || n < 1 {
		return nil, errors.New("If-Match must be the event's version number")
	}
	v := int32(n)
	return &v, nil
}

// respondVersionConflict answers 412: the event changed since the client read it. The body carries the version now and the
// current event, so a client that lost a response can see whether its own change already landed.
func (h *EventHandler) respondVersionConflict(c *gin.Context, eventID, organizerID uuid.UUID, current int32) {
	body := gin.H{
		"code":           "VERSION_CONFLICT",
		"message":        "This event was changed by someone else. Reload it and try again.",
		"requestId":      requestIDFor(c),
		"currentVersion": current,
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
	defer cancel()
	if event, err := h.eventService.GetEventByID(ctx, eventID, &organizerID); err == nil && event != nil {
		body["event"] = event
	}
	c.Header("ETag", fmt.Sprintf(`"%d"`, current))
	c.JSON(http.StatusPreconditionFailed, body)
}
