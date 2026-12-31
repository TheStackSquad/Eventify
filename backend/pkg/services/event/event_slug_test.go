package event

import (
	"regexp"
	"strings"
	"testing"
)

func TestNewEventSlug(t *testing.T) {
	a, b := newEventSlug("Lagos Jazz Night"), newEventSlug("Lagos Jazz Night")
	if a == b {
		t.Fatalf("two events with the same title must get different slugs, got %q twice", a)
	}
	if !regexp.MustCompile(`-[0-9a-f]{6}$`).MatchString(a) {
		t.Errorf("a slug ends with a random 6-character suffix, got %q", a)
	}
	if long := newEventSlug(strings.Repeat("x", 400)); len(long) > 255 {
		t.Errorf("a slug must fit the column (255), got %d", len(long))
	}
	if empty := newEventSlug("!!!"); !strings.HasPrefix(empty, "event-") && !strings.Contains(empty, "-") {
		t.Errorf("a title with no usable characters still gets a slug, got %q", empty)
	}
}
