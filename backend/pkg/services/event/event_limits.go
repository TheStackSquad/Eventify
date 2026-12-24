// backend/pkg/services/event/event_limits.go
//
// The numbers from EVENT-CONTRACT.md (editRules.limits). They are constants for now; a later patch serves them from
// GET /api/events/limits so the frontend never keeps its own copy.
// The minimum price for a paid ticket (proposed N100) is NOT enforced yet: it is still an owner decision.

package event

const (
	TitleMin           = 3
	TitleMax           = 120
	DescriptionMin     = 10
	DescriptionMax     = 5000
	CategoryMax        = 100
	VenueNameMax       = 150
	VenueAddressMax    = 255
	CityMax            = 100
	StateMax           = 100
	CountryMax         = 100
	VirtualPlatformMax = 100
	MeetingLinkMax     = 255
	ImageURLMax        = 255
	TagsMax            = 10
	TagMax             = 30
	TiersMax           = 10
	TierNameMax        = 100
	TierDescriptionMax = 255
	QuantityMax        = 30000 // per tier
	ShowCapacityMax    = 30000 // all tiers together
	MaxAttendeesMax    = 30000
	PriceMaxKobo       = 500000000 // N5,000,000 per ticket
	MaxDurationDays    = 90
)
