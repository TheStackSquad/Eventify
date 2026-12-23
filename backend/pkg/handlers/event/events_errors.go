// backend/pkg/handlers/event/events_errors.go
//
// One place that turns an error from the event service into the HTTP answer:
//   { "code": "...", "message": "...", "errors": { "<json path>": "..." }, "requestId": "..." }
// The body never carries the internal error text (that stays in the log) and never an "error" key.

package event

import (
	"errors"
	"net/http"
	"regexp"

	serviceevent "github.com/eventify/backend/pkg/services/event"
	"github.com/eventify/backend/pkg/utils"
	"github.com/gin-gonic/gin"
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
	var appErr *utils.AppError

	switch {
	case errors.As(err, &invalid):
		writeEventError(c, http.StatusBadRequest, "INVALID_INPUT", "Invalid request data", invalid.Fields)
	case errors.As(err, &gone):
		writeEventError(c, http.StatusNotFound, "EVENT_NOT_FOUND", "Event not found", nil)
	case errors.As(err, &sales):
		writeEventError(c, http.StatusConflict, "EVENT_HAS_SALES", "This event already has ticket sales, so it can't be deleted. Cancel it instead.", nil)
	case errors.As(err, &appErr):
		// Existing behaviour: the status and message the application error carries (the code is added from the message).
		writeEventError(c, appErr.HTTPStatus(), "", appErr.Message, nil)
	default:
		writeEventError(c, http.StatusInternalServerError, fallbackCode, fallbackMessage, nil)
	}
}
