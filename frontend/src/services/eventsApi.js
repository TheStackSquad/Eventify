// frontend/src/services/eventsApi.js
import backendInstance from "@/axiosConfig/axios";
import { API_ENDPOINTS } from "@/utils/constants/globalConstants";

const IS_DEV = process.env.NODE_ENV === "development";

const normalizeEventsResponse = (axiosResponse) => {
  const responseData = axiosResponse.data;
  if (responseData?.data?.events) return responseData.data.events;
  if (responseData?.events) return responseData.events;
  if (Array.isArray(responseData)) return responseData;
  return [];
};

// Accepts an AXIOS response (not the body). Handles every shape the backend uses:
//   { status, data: { event } }   the contract shape
//   { message, event }            today's update handler
//   { message, data: { event } }  today's create handler
//   the event object itself       today's GET handlers
export const normalizeEventResponse = (axiosResponse) => {
  const responseData = axiosResponse?.data;
  if (responseData?.data?.event) return responseData.data.event;
  if (responseData?.event) return responseData.event;
  if (responseData?.data) return responseData.data;
  return responseData || {};
};

const normalizeAnalyticsResponse = (axiosResponse) => {
  const responseData = axiosResponse.data;
  if (responseData?.data?.analytics) return responseData.data.analytics;
  if (responseData?.analytics) return responseData.analytics;
  if (responseData?.data) return responseData.data;
  return responseData || {};
};

// Fills ":eventId" (and the older ":id") in an endpoint template.
export const buildEventUrl = (template, eventId) =>
  template.replace(":eventId", encodeURIComponent(eventId)).replace(":id", encodeURIComponent(eventId));

const assertEventId = (eventId, message = "Event ID is required") => {
  if (!eventId || eventId === "undefined") throw new Error(message);
};

export async function createEventApi(eventData) {
  try {
    const response = await backendInstance.post(
      API_ENDPOINTS.EVENTS.CREATE,
      eventData,
    );
    return normalizeEventResponse(response);
  } catch (error) {
    console.error("[createEventApi]", error.response?.data?.message || error.message);
    throw error;
  }
}

export async function fetchUserEventsApi() {
  const response = await backendInstance.get(API_ENDPOINTS.EVENTS.MY_EVENTS);
  return normalizeEventsResponse(response);
}

export async function fetchAllEventsApi({ limit = 8, offset = 0 } = {}) {
  const response = await backendInstance.get(API_ENDPOINTS.EVENTS.BASE, {
    params: { limit, offset },
  });

  // Return both fields: eventsPageClient reads total to drive hasMore
  const raw = response.data;
  return {
    events: raw?.data?.events ?? raw?.events ?? [],
    total: raw?.total ?? 0,
  };
}

// PUBLIC detail route (no auth, trimmed view in the contract).
export async function fetchEventByIdApi(eventId) {
  assertEventId(eventId);
  const endpoint = buildEventUrl(API_ENDPOINTS.EVENTS.GET_BY_ID, eventId);
  const response = await backendInstance.get(endpoint);
  return normalizeEventResponse(response);
}

// OWNER detail route (auth + ownership; the full view the edit form needs).
// The path is the same as UPDATE: GET and PATCH/PUT share /api/events/:eventId.
export async function fetchOwnerEventByIdApi(eventId) {
  assertEventId(eventId);
  const endpoint = buildEventUrl(API_ENDPOINTS.EVENTS.UPDATE, eventId);
  const response = await backendInstance.get(endpoint);
  return normalizeEventResponse(response);
}

export async function fetchEventAnalyticsApi(eventId) {
  assertEventId(eventId);
  const endpoint = buildEventUrl(API_ENDPOINTS.EVENTS.ANALYTICS, eventId);
  const response = await backendInstance.get(endpoint);
  return normalizeAnalyticsResponse(response);
}

// `updates` is the payload ALREADY built by prepareEventPayload (useEventSubmission does that);
// it is sent as-is. (It used to be prepared a second time here.)
export async function updateEventApi({ eventId, updates }) {
  assertEventId(eventId, "Invalid event ID provided to updateEventApi");

  const endpoint = buildEventUrl(API_ENDPOINTS.EVENTS.UPDATE, eventId);
  try {
    if (IS_DEV) console.log("[updateEventApi] PUT", endpoint, Object.keys(updates || {}));
    const response = await backendInstance.put(endpoint, updates);
    return normalizeEventResponse(response); // the AXIOS response, so every body shape works (E10)
  } catch (error) {
    console.error("[updateEventApi]", error.response?.data?.message || error.message);
    throw error;
  }
}

// Delete: fills ":eventId" (the constant's placeholder; the old code replaced ":id" and sent a literal URL, E9).
// A 404 means the event is already gone, which is what the caller wanted.
export async function deleteEventApi(eventId) {
  assertEventId(eventId, "Event ID is required to delete an event");
  const endpoint = buildEventUrl(API_ENDPOINTS.EVENTS.DELETE, eventId);
  try {
    await backendInstance.delete(endpoint);
    return { eventId };
  } catch (error) {
    if (error.response?.status === 404) return { eventId, alreadyDeleted: true };
    throw error;
  }
}

export async function searchEventsApi(query) {
  if (!query) return { dbResults: [], aiSuggestions: [] };

  try {
    const response = await backendInstance.get(API_ENDPOINTS.EVENTS.SEARCH, {
      params: { q: query },
    });
    return response.data;
  } catch (error) {
    console.error("[searchEventsApi]", error.message);
    return { dbResults: [], aiSuggestions: [] };
  }
}
