// frontend/src/__tests__/common/forYouRating.test.js

import {
  transformSingleVendor,
  transformLeaderboardData,
} from "@/app/for-you/utils/transformer";

const base = {
  vendorId: "v1",
  name: "Ada Kitchen",
  category: "caterer",
  pvsScore: 88,
  reviewCount: 3,
};

describe("For-You ratings", () => {
  beforeEach(() => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it("shows the real average of reviews, rounded to one decimal", () => {
    const vendor = transformSingleVendor({ ...base, avgRating: 4.333 });
    expect(vendor.avgRating).toBeCloseTo(4.333);
    expect(vendor.rating).toBe("4.3");
  });

  it("reads the snake_case name too", () => {
    expect(transformSingleVendor({ ...base, avg_rating: 3.5 }).rating).toBe(
      "3.5",
    );
  });

  it.each([[null], [undefined], [0], [-1], ["abc"]])(
    "has no rating when avgRating is %p",
    (avgRating) => {
      const vendor = transformSingleVendor({ ...base, avgRating });
      expect(vendor.avgRating).toBeNull();
      expect(vendor.rating).toBeNull();
    },
  );

  it("never turns the trust score into stars", () => {
    const vendor = transformSingleVendor({ ...base, pvsScore: 100 });
    expect(vendor.rating).toBeNull();
    expect(vendor.score).toBe(100);
  });

  it("keeps the review count", () => {
    expect(transformSingleVendor({ ...base, avgRating: 5 }).reviewCount).toBe(
      3,
    );
  });

  it("sorts a category by trust score and keeps each vendor's own rating", () => {
    const out = transformLeaderboardData({
      caterer: [
        { ...base, vendorId: "a", pvsScore: 60, avgRating: 5 },
        { ...base, vendorId: "b", pvsScore: 90, avgRating: null },
      ],
    });
    expect(out.caterer.map((v) => v.id)).toEqual(["b", "a"]);
    expect(out.caterer[0].rating).toBeNull();
    expect(out.caterer[1].rating).toBe("5.0");
  });
});