package event

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	serviceevent "github.com/eventify/backend/pkg/services/event"
	"github.com/eventify/backend/pkg/utils"
	"github.com/gin-gonic/gin"
	"github.com/gin-gonic/gin/binding"
)

func answer(t *testing.T, err error, requestID string) (int, map[string]interface{}, http.Header) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodPost, "/x", nil)
	if requestID != "" {
		c.Request.Header.Set("X-Request-Id", requestID)
	}
	respondEventError(c, err, "SAVE_FAILED", "Failed to update event")
	var body map[string]interface{}
	if e := json.Unmarshal(rec.Body.Bytes(), &body); e != nil {
		t.Fatalf("body is not JSON: %v", e)
	}
	return rec.Code, body, rec.Header()
}

func TestRespondEventError(t *testing.T) {
	status, body, _ := answer(t, &serviceevent.InvalidFieldsError{Fields: map[string]string{"eventTitle": "Event title is required."}}, "")
	if status != 400 || body["code"] != "INVALID_INPUT" || body["errors"].(map[string]interface{})["eventTitle"] == nil {
		t.Errorf("validation: %d %v", status, body)
	}

	status, body, _ = answer(t, fmt.Errorf("wrapped: %w", &serviceevent.EventNotFoundError{Cause: errors.New("sql: no rows")}), "")
	if status != 404 || body["code"] != "EVENT_NOT_FOUND" || body["message"] != "Event not found" {
		t.Errorf("not found: %d %v", status, body)
	}

	status, body, _ = answer(t, &serviceevent.EventHasSalesError{}, "")
	if status != 409 || body["code"] != "EVENT_HAS_SALES" {
		t.Errorf("sales: %d %v", status, body)
	}

	status, body, _ = answer(t, utils.NewError(utils.ErrCategoryValidation, "invalid thing", nil), "")
	if status != 400 || body["message"] != "invalid thing" {
		t.Errorf("app error: %d %v", status, body)
	}
}

func TestConflictAnswers(t *testing.T) {
	status, body, _ := answer(t, &serviceevent.FieldLockedError{Fields: map[string]string{"tickets[0].price": "The price can't change once tickets are sold or reserved."}}, "")
	if status != 409 || body["code"] != "FIELD_LOCKED" || body["errors"].(map[string]interface{})["tickets[0].price"] == nil {
		t.Errorf("field locked: %d %v", status, body)
	}
	status, body, _ = answer(t, &serviceevent.TierHasSalesError{TierName: "General"}, "")
	if status != 409 || body["code"] != "TIER_HAS_SALES" {
		t.Errorf("tier has sales: %d %v", status, body)
	}
	if _, has := body["error"]; has {
		t.Error("no error key")
	}
}

func TestParseIfMatch(t *testing.T) {
	cases := map[string]int32{"3": 3, `"3"`: 3, `W/"12"`: 12, " 7 ": 7}
	for in, want := range cases {
		got, err := parseIfMatch(in)
		if err != nil || got == nil || *got != want {
			t.Errorf("%q: got %v %v, want %d", in, got, err, want)
		}
	}
	for _, in := range []string{"", "*"} {
		if got, err := parseIfMatch(in); got != nil || err != nil {
			t.Errorf("%q means no version given, got %v %v", in, got, err)
		}
	}
	for _, in := range []string{"abc", "0", "-2", `"x"`, "99999999999"} {
		if _, err := parseIfMatch(in); err == nil {
			t.Errorf("%q must be refused", in)
		}
	}
}

func TestUnexpectedErrorShowsNoDetail(t *testing.T) {
	status, body, _ := answer(t, errors.New(`pq: duplicate key value violates unique constraint "events_event_slug_key"`), "")
	if status != 500 || body["code"] != "SAVE_FAILED" || body["message"] != "Failed to update event" {
		t.Fatalf("unexpected: %d %v", status, body)
	}
	if _, has := body["error"]; has {
		t.Error("the body must never carry an error key")
	}
	if leaked := fmt.Sprint(body); strings.Contains(leaked, "pq:") || strings.Contains(leaked, "duplicate key") || strings.Contains(leaked, "violates") {
		t.Errorf("internal text leaked: %v", body)
	}
}

func TestRequestID(t *testing.T) {
	_, body, header := answer(t, errors.New("x"), "client-id-1")
	if body["requestId"] != "client-id-1" || header.Get("X-Request-Id") != "client-id-1" {
		t.Errorf("a safe client id is kept: %v %v", body["requestId"], header.Get("X-Request-Id"))
	}
	_, body, _ = answer(t, errors.New("x"), "bad id with spaces <script>")
	if id, _ := body["requestId"].(string); id == "" || id == "bad id with spaces <script>" {
		t.Errorf("an unsafe id is replaced: %v", body["requestId"])
	}
	_, body, _ = answer(t, errors.New("x"), "")
	if id, _ := body["requestId"].(string); len(id) < 8 {
		t.Errorf("an id is generated: %v", body["requestId"])
	}
}

func TestJSONPathFromNamespace(t *testing.T) {
	cases := map[string]string{
		"EventCreateRequest.EventTitle":              "eventTitle",
		"EventCreateRequest.EventImageURL":           "eventImage",
		"EventCreateRequest.TicketTiers[0].TierName": "ticketTiers[0].tierName",
		"EventCreateRequest.TicketTiers[2].Quantity": "ticketTiers[2].quantity",
	}
	for in, want := range cases {
		if got := jsonPathFromNamespace(in); got != want {
			t.Errorf("%s: got %s, want %s", in, got, want)
		}
	}
}

func TestUpdateBindingNamesAreTheUpdateRequestsOwn(t *testing.T) {
	cases := map[string]string{
		"EventUpdateDTO.EventDescription": "description",
		"EventUpdateDTO.EventImageURL":    "imageUrl",
		"EventUpdateDTO.Tickets[0].Name":  "tickets[0].name",
		"EventUpdateDTO.StartDate":        "startDate",
	}
	for in, want := range cases {
		if got := jsonPathFromNamespace(in); got != want {
			t.Errorf("%s: got %s, want %s", in, got, want)
		}
	}
}

func TestBindingFieldErrorsUseJSONNames(t *testing.T) {
	err := binding.Validator.ValidateStruct(&EventCreateRequest{EventType: "hybrid"})
	got := bindingFieldErrors(err)
	for _, want := range []string{"eventTitle", "eventDescription", "eventImage", "category", "eventType", "startDate", "endDate", "ticketTiers"} {
		if got[want] == "" {
			t.Errorf("expected a message for %q, got %v", want, got)
		}
	}
	for key := range got {
		if key != strings.ToLower(key[:1])+key[1:] {
			t.Errorf("%q still looks like a Go field name", key)
		}
	}
	if bindingFieldErrors(errors.New("unexpected EOF")) != nil {
		t.Error("a body that is not JSON has no field to name")
	}
}
