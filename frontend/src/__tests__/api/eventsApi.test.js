// frontend/src/__tests__/api/eventsApi.test.js
// Covers E9 (delete URL), E10 (update response shape) and the owner detail route.

jest.mock("@/axiosConfig/axios", () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));

jest.mock("@/utils/constants/globalConstants", () => ({
  API_ENDPOINTS: {
    EVENTS: {
      BASE: "/events",
      GET_BY_ID: "/events/:eventId",
      SEARCH: "/events/search",
      CREATE: "/api/events/create",
      UPDATE: "/api/events/:eventId",
      DELETE: "/api/events/:eventId",
      MY_EVENTS: "/api/events/my-events",
      ANALYTICS: "/api/events/:eventId/analytics",
    },
  },
}));

const backend = require("@/axiosConfig/axios").default;
const api = require("@/services/eventsApi");

const ID = "22222222-2222-4222-8222-222222222222";
const EVENT = { id: ID, eventTitle: "T", eventImage: "https://x/y.jpg" };

beforeEach(() => {
  jest.clearAllMocks();
});

describe("buildEventUrl", () => {
  it("fills :eventId and the older :id, and encodes the id", () => {
    expect(api.buildEventUrl("/api/events/:eventId", ID)).toBe(`/api/events/${ID}`);
    expect(api.buildEventUrl("/api/events/:id", ID)).toBe(`/api/events/${ID}`);
    expect(api.buildEventUrl("/api/events/:eventId", "a/b")).toBe("/api/events/a%2Fb");
  });
});

describe("E9: delete uses the real event id", () => {
  it("calls DELETE /api/events/<id>, never the literal placeholder", async () => {
    backend.delete.mockResolvedValue({ status: 204 });
    const result = await api.deleteEventApi(ID);
    expect(backend.delete).toHaveBeenCalledWith(`/api/events/${ID}`);
    expect(result).toEqual({ eventId: ID });
  });

  it("treats 404 as already deleted", async () => {
    backend.delete.mockRejectedValue({ response: { status: 404 } });
    expect(await api.deleteEventApi(ID)).toEqual({ eventId: ID, alreadyDeleted: true });
  });

  it("rethrows other failures and refuses a missing id", async () => {
    backend.delete.mockRejectedValue({ response: { status: 409 } });
    await expect(api.deleteEventApi(ID)).rejects.toMatchObject({ response: { status: 409 } });
    backend.delete.mockClear();
    await expect(api.deleteEventApi(undefined)).rejects.toThrow(/required/);
    await expect(api.deleteEventApi("undefined")).rejects.toThrow(/required/);
    expect(backend.delete).not.toHaveBeenCalled();
  });
});

describe("E10: update returns the event, whatever the body shape", () => {
  it.each([
    ["today's update handler { message, event }", { message: "ok", event: EVENT }],
    ["contract shape { status, data: { event } }", { status: "success", data: { event: EVENT } }],
    ["create-style { message, data: { event } }", { message: "ok", data: { event: EVENT } }],
    ["the event itself", EVENT],
  ])("normalizes %s", async (_label, body) => {
    backend.put.mockResolvedValue({ status: 200, data: body });
    const result = await api.updateEventApi({ eventId: ID, updates: { eventTitle: "T" } });
    expect(result.id).toBe(ID);
    expect(result.eventImage).toBe("https://x/y.jpg");
  });

  it("sends the payload exactly as given (no second preparation) to the right URL", async () => {
    backend.put.mockResolvedValue({ status: 200, data: { event: EVENT } });
    const updates = { eventTitle: "T", startDate: "2027-01-16T18:00:00+01:00", timezone: "Africa/Lagos", tickets: [] };
    await api.updateEventApi({ eventId: ID, updates });
    expect(backend.put).toHaveBeenCalledWith(`/api/events/${ID}`, updates);
  });

  it("rejects a missing or 'undefined' id before any request", async () => {
    await expect(api.updateEventApi({ eventId: "undefined", updates: {} })).rejects.toThrow(/Invalid event ID/);
    await expect(api.updateEventApi({ eventId: undefined, updates: {} })).rejects.toThrow(/Invalid event ID/);
    expect(backend.put).not.toHaveBeenCalled();
  });

  it("rethrows server errors so the caller can show them", async () => {
    backend.put.mockRejectedValue({ response: { status: 409, data: { message: "locked" } } });
    await expect(api.updateEventApi({ eventId: ID, updates: {} })).rejects.toMatchObject({ response: { status: 409 } });
  });
});

describe("owner and public detail routes", () => {
  it("the owner route is /api/events/<id>; the public route stays /events/<id>", async () => {
    backend.get.mockResolvedValue({ data: EVENT });
    await api.fetchOwnerEventByIdApi(ID);
    await api.fetchEventByIdApi(ID);
    expect(backend.get).toHaveBeenCalledWith(`/api/events/${ID}`);
    expect(backend.get).toHaveBeenCalledWith(`/events/${ID}`);
  });

  it("both refuse a missing id", async () => {
    await expect(api.fetchOwnerEventByIdApi(undefined)).rejects.toThrow(/required/);
    await expect(api.fetchEventByIdApi("")).rejects.toThrow(/required/);
  });
});

describe("create", () => {
  it("posts to the create route and returns the event from { message, data: { event } }", async () => {
    backend.post.mockResolvedValue({ status: 201, data: { message: "ok", data: { eventId: ID, event: EVENT } } });
    const result = await api.createEventApi({ eventTitle: "T" });
    expect(backend.post).toHaveBeenCalledWith("/api/events/create", { eventTitle: "T" });
    expect(result.id).toBe(ID);
  });
});

describe("list and analytics keep working", () => {
  it("my-events and analytics normalize their bodies", async () => {
    backend.get.mockResolvedValueOnce({ data: { events: [EVENT], total: 1 } });
    expect(await api.fetchUserEventsApi()).toEqual([EVENT]);
    backend.get.mockResolvedValueOnce({ data: { status: "success", data: { overview: { status: "upcoming" } } } });
    expect(await api.fetchEventAnalyticsApi(ID)).toEqual({ overview: { status: "upcoming" } });
    expect(backend.get).toHaveBeenCalledWith(`/api/events/${ID}/analytics`);
  });
});
