//backend/pkg/models/vendor_ranking_test.go

package models

import (
	"encoding/json"
	"testing"
)

func TestVendorRankingAvgRatingJSON(t *testing.T) {
	avg := 4.33
	cases := []struct {
		name string
		avg  *float64
		want interface{}
	}{
		{"a vendor with reviews", &avg, 4.33},
		{"a vendor without reviews", nil, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			raw, err := json.Marshal(VendorRanking{Name: "Ada Kitchen", PVSScore: 88, AvgRating: tc.avg})
			if err != nil {
				t.Fatal(err)
			}
			var out map[string]interface{}
			if err := json.Unmarshal(raw, &out); err != nil {
				t.Fatal(err)
			}
			got, present := out["avgRating"]
			if !present {
				t.Fatal("avgRating must always be present, as null when there are no reviews")
			}
			if got != tc.want {
				t.Fatalf("avgRating = %v, want %v", got, tc.want)
			}
			if out["pvsScore"] != float64(88) {
				t.Fatalf("pvsScore = %v, want 88: the trust score stays separate from the rating", out["pvsScore"])
			}
		})
	}
}