// backend/pkg/services/vendor/analytics_tier_gate_basic_test.go

package vendor

import (
	"testing"

	"github.com/eventify/backend/pkg/models"
)

func fullAnalyticsFixture() *models.VendorAnalyticsResponse {
	return &models.VendorAnalyticsResponse{
		VendorName: "Ada Kitchen",
		Category:   "caterer",
		Overview: models.VendorOverview{
			CurrentPVSScore: 80, TotalInquiries: 12, TotalViews: 340, TotalReviews: 9, AverageRating: 4.6, IsVerified: true,
		},
		Inquiries: models.VendorInquiries{
			Total: 12, Pending: 3, ResponseRate: 0, InquiryTrend: "increasing",
			RecentInquiries: []models.RecentInquiry{{}},
		},
		Reviews: models.VendorReviews{TotalReviews: 9, AverageRating: 4.6},
	}
}

func TestBasicTier_SeesDemandNumbersThatFreeDoesNot(t *testing.T) {
	s := &vendorAnalyticsServiceImpl{}
	full := fullAnalyticsFixture()

	basic := s.buildBasicTierAnalytics(full)
	free := s.buildFreeTierAnalytics(full)

	if basic.Overview.TotalViews != 340 || basic.Overview.TotalInquiries != 12 {
		t.Fatalf("Basic must see views and inquiries, got views=%d inquiries=%d", basic.Overview.TotalViews, basic.Overview.TotalInquiries)
	}
	if free.Overview.TotalViews != 0 || free.Overview.TotalInquiries != 0 {
		t.Fatalf("Free must not see views or inquiries, got views=%d inquiries=%d", free.Overview.TotalViews, free.Overview.TotalInquiries)
	}
	if basic.Inquiries.Total != 12 || basic.Inquiries.InquiryTrend != "increasing" {
		t.Fatalf("Basic must see the inquiry total and trend, got %+v", basic.Inquiries)
	}
}

func TestBasicTier_KeepsCustomerDetailsAndPlaceholdersOut(t *testing.T) {
	basic := (&vendorAnalyticsServiceImpl{}).buildBasicTierAnalytics(fullAnalyticsFixture())
	if len(basic.Inquiries.RecentInquiries) != 0 {
		t.Fatal("recent inquiries carry customer details and stay out of Basic")
	}
	if basic.Inquiries.Pending != 0 || basic.Inquiries.ResponseRate != 0 || basic.Inquiries.AverageResponseTime != "" {
		t.Fatalf("placeholder inquiry metrics must not be shown, got %+v", basic.Inquiries)
	}
}

func TestBasicTier_SeesFullReviewsAndNamesWhatPremiumAdds(t *testing.T) {
	basic := (&vendorAnalyticsServiceImpl{}).buildBasicTierAnalytics(fullAnalyticsFixture())
	if basic.Reviews.TotalReviews != 9 || basic.Reviews.AverageRating != 4.6 {
		t.Fatalf("Basic must see its reviews, got %+v", basic.Reviews)
	}
	if basic.Restrictions == nil || basic.Restrictions.Tier != "basic" || len(basic.Restrictions.MissingFeatures) == 0 {
		t.Fatalf("Basic must be told what Premium adds, got %+v", basic.Restrictions)
	}
}