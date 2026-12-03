import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import VendorListingPage from "@/app/vendor/vendorListingPage";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

const mockUseVendors = jest.fn();
jest.mock("@/utils/hooks/useVendorData", () => ({
  useVendors: (...args) => mockUseVendors(...args),
}));

jest.mock(
  "@/components/common/loading/loadingSpinner",
  () =>
    function MockSpinner() {
      return <div data-testid="spinner" />;
    },
);

jest.mock(
  "@/components/vendorUI/components/layout/heroUI",
  () =>
    function MockHero() {
      return null;
    },
);

jest.mock(
  "@/components/vendorUI/components/lists/vendorListingView",
  () =>
    function MockView({ vendors, onLoadMore, onSearch, pagination }) {
      return (
        <div>
          <ul data-testid="ids">
            {vendors.map((v) => (
              <li key={v.id}>{v.id}</li>
            ))}
          </ul>
          <span data-testid="has-more">{String(pagination.hasMore)}</span>
          <button data-testid="more" onClick={onLoadMore}>
            more
          </button>
          <button data-testid="search" onClick={() => onSearch("cake")}>
            search
          </button>
        </div>
      );
    },
);

// A fake server: 30 vendors in general, 2 for the search "cake".
const ALL = Array.from({ length: 30 }, (_, i) => ({ id: `v${i + 1}` }));
const CAKE = [{ id: "c1" }, { id: "c2" }];

// Builds a NEW data object on every call, like a hook that does not keep its result stable.
const respond = ({ search, page, limit }) => {
  const source = search === "cake" ? CAKE : ALL;
  const start = (page - 1) * limit;
  return {
    data: {
      vendors: source.slice(start, start + limit),
      pagination: {
        currentPage: page,
        pageSize: limit,
        totalCount: source.length,
        hasMore: start + limit < source.length,
      },
    },
    isLoading: false,
    isFetching: false,
    isPlaceholderData: false,
    isError: false,
    error: null,
  };
};

// A page that keeps re-rendering must fail the test, not hang the whole run.
let renders = 0;
const guarded = (fn) => (params) => {
  renders += 1;
  if (renders > 200)
    throw new Error("Render loop: the page keeps re-rendering");
  return fn(params);
};

const ids = () => screen.getAllByRole("listitem").map((li) => li.textContent);
const clickMore = () => fireEvent.click(screen.getByTestId("more"));

beforeEach(() => {
  renders = 0;
  mockUseVendors.mockReset();
  mockUseVendors.mockImplementation(guarded(respond));
});

describe("vendor listing: Load more", () => {
  it("settles even when the hook returns a new data object on every render", () => {
    render(<VendorListingPage />);
    expect(renders).toBeLessThan(20);
  });

  it("shows the first page of 12", () => {
    render(<VendorListingPage />);
    expect(ids()).toHaveLength(12);
    expect(ids()[0]).toBe("v1");
    expect(screen.getByTestId("has-more")).toHaveTextContent("true");
  });

  it("appends the next page instead of replacing the list", () => {
    render(<VendorListingPage />);
    clickMore();
    expect(ids()).toHaveLength(24);
    expect(ids()[0]).toBe("v1");
    expect(ids()[23]).toBe("v24");
  });

  it("keeps appending to the last page, then stops offering more", () => {
    render(<VendorListingPage />);
    clickMore();
    clickMore();
    expect(ids()).toHaveLength(30);
    expect(screen.getByTestId("has-more")).toHaveTextContent("false");
  });

  it("shows a vendor once even when two pages both return it", () => {
    mockUseVendors.mockImplementation(
      guarded((params) => {
        const result = respond(params);
        if (params.page === 2 && params.search !== "cake") {
          result.data.vendors = [{ id: "v12" }, ...result.data.vendors]; // v12 shifted to page 2
        }
        return result;
      }),
    );
    render(<VendorListingPage />);
    clickMore();
    expect(ids()).toHaveLength(24);
    expect(new Set(ids()).size).toBe(24);
  });

  it("does not add the previous response while the next page is loading", () => {
    let loadingNext = false;
    mockUseVendors.mockImplementation(
      guarded((params) => {
        if (loadingNext && params.page === 2) {
          // react-query keeps showing page 1's data, flagged as placeholder, until page 2 arrives
          return {
            ...respond({ ...params, page: 1 }),
            isPlaceholderData: true,
            isFetching: true,
          };
        }
        return respond(params);
      }),
    );
    const { rerender } = render(<VendorListingPage />);
    loadingNext = true;
    clickMore();
    expect(ids()).toHaveLength(12);

    loadingNext = false;
    rerender(<VendorListingPage />);
    expect(ids()).toHaveLength(24);
    expect(new Set(ids()).size).toBe(24);
  });

  it("a new search starts again from page 1 with only the new results", () => {
    render(<VendorListingPage />);
    clickMore();
    expect(ids()).toHaveLength(24);

    fireEvent.click(screen.getByTestId("search"));
    expect(ids()).toEqual(["c1", "c2"]);
    expect(screen.getByTestId("has-more")).toHaveTextContent("false");
  });

  it("never mixes the old search into the new one while it loads", () => {
    let loadingSearch = false;
    mockUseVendors.mockImplementation(
      guarded((params) => {
        if (loadingSearch && params.search === "cake") {
          // the previous search's page 2, kept as placeholder
          return {
            ...respond({ search: "", page: 2, limit: params.limit }),
            isPlaceholderData: true,
            isFetching: true,
          };
        }
        return respond(params);
      }),
    );
    const { rerender } = render(<VendorListingPage />);
    clickMore();

    loadingSearch = true;
    fireEvent.click(screen.getByTestId("search"));
    loadingSearch = false;
    rerender(<VendorListingPage />);
    expect(ids()).toEqual(["c1", "c2"]);
  });
});
