// frontend/src/utils/hooks/useEvents.js

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { transformEventToFormData } from "@/app/events/create-events/utils/eventTransformers";
import { useAuth } from "./useAuth";
import {
  fetchUserEventsApi,
  fetchAllEventsApi,
  fetchEventByIdApi,
  fetchOwnerEventByIdApi,
  fetchEventAnalyticsApi,
  createEventApi,
  updateEventApi,
  deleteEventApi,
} from "@/services/eventsApi";
import {
  ensureTransformedData,
  friendlyOwnerEventError,
  isEventOwner,
  retryDelay,
  shouldRetryMutation,
  shouldRetryQuery,
} from "./eventsQueryHelpers";

const IS_DEV = process.env.NODE_ENV === "development";

// QUERY KEYS

export const eventKeys = {
  all: ["events"],
  lists: () => [...eventKeys.all, "list"],
  list: () => [...eventKeys.lists()],
  users: () => [...eventKeys.all, "user"],
  user: (userId) => [...eventKeys.users(), userId],
  details: () => [...eventKeys.all, "detail"],
  detail: (eventId) => [...eventKeys.details(), eventId],
  // The owner's full view (what the edit form loads). Kept apart from the public detail cache.
  ownerDetail: (eventId) => [...eventKeys.all, "owner-detail", eventId],
  analytics: (eventId) => [...eventKeys.all, "analytics", eventId],
};

// SHARED CONFIGURATION

const QUERY_CONFIG = {
  staleTime: 5 * 60 * 1000, // 5 minutes
  gcTime: 10 * 60 * 1000, // 10 minutes (formerly cacheTime)
  retry: shouldRetryQuery,
  retryDelay,
};

// Update and delete are safe to repeat; retried only for network and 502/503/504 failures (never 4xx).
const MUTATION_RETRY_CONFIG = {
  retry: shouldRetryMutation,
  retryDelay,
};

// QUERY HOOKS - PUBLIC & PROTECTED

//Fetch all events (PUBLIC - no auth required)
export function useAllEvents() {
  return useQuery({
    queryKey: eventKeys.list(),
    queryFn: fetchAllEventsApi,
    ...QUERY_CONFIG,
    enabled: true, // Public endpoint - always enabled
  });
}

//Fetch events for specific user (PROTECTED)
export function useUserEvents(userId, isEnabled = true) {
  const { isAuthenticated } = useAuth();

  return useQuery({
    queryKey: eventKeys.user(userId),
    queryFn: () => fetchUserEventsApi(userId),
    ...QUERY_CONFIG,
    enabled: isAuthenticated && !!userId && isEnabled,
  });
}

// Fetch single event by ID from the PUBLIC route (trimmed view).
export function useEvent(eventId, options = {}) {
  return useQuery({
    queryKey: eventKeys.detail(eventId),
    queryFn: async () => {
      const response = await fetchEventByIdApi(eventId);
      // Transform the data (only structure, no price conversion)
      return transformEventToFormData(response);
    },
    ...QUERY_CONFIG,
    staleTime: 60 * 60 * 1000, // 1 hour (events don't change often)
    enabled: options.enabled !== undefined ? options.enabled : !!eventId,
    ...options,
  });
}

// Fetch the event for EDITING from the OWNER route (auth + ownership, full view).
// Never served from a cache: sold counts and locks must be current, and the form
// initialises only once from whatever this returns.
export function useOwnerEvent(eventId, options = {}) {
  return useQuery({
    queryKey: eventKeys.ownerDetail(eventId),
    queryFn: async () => {
      let response;
      try {
        response = await fetchOwnerEventByIdApi(eventId);
      } catch (error) {
        throw friendlyOwnerEventError(error);
      }
      const event = ensureTransformedData(response);
      if (!event) throw new Error("Event not found");
      return event;
    },
    ...QUERY_CONFIG,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
    enabled: options.enabled !== undefined ? options.enabled : !!eventId,
    ...options,
  });
}

//Fetch event analytics (PROTECTED)
export function useEventAnalytics(eventId, isEnabled = true) {
  const { isAuthenticated } = useAuth();

  return useQuery({
    queryKey: eventKeys.analytics(eventId),
    queryFn: () => fetchEventAnalyticsApi(eventId),
    ...QUERY_CONFIG,
    staleTime: 1 * 60 * 1000, // 1 minute (analytics change frequently)
    enabled: isAuthenticated && !!eventId && isEnabled,
  });
}

// MUTATION HOOKS - ALL REQUIRE AUTHENTICATION

//Create new event (PROTECTED)
// No automatic retry: a retried create can make a duplicate event until the backend supports idempotency keys.
export function useCreateEvent() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createEventApi,
    retry: false,
    onSuccess: () => {
      // Refresh the lists. The create response is NOT cached as the event's detail: it carries no
      // ticket tiers, so the edit page would have shown an event without tickets.
      queryClient.invalidateQueries({ queryKey: eventKeys.lists() });
      queryClient.invalidateQueries({ queryKey: eventKeys.users() });
    },
    onError: (error) => {
      console.error("[useCreateEvent] Failed:", {
        message: error.response?.data?.message || error.message,
        status: error.response?.status,
      });
    },
  });
}

// update event (PROTECTED)
export function useUpdateEvent() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ eventId, updates }) => updateEventApi({ eventId, updates }),
    ...MUTATION_RETRY_CONFIG,
    // No optimistic update: the cache holds a form-shaped event and the payload is not form-shaped,
    // so merging them corrupted it. The cache is replaced from the server's response instead.
    onSuccess: (updatedEvent, variables) => {
      const transformed = ensureTransformedData(updatedEvent);
      if (transformed) {
        queryClient.setQueryData(eventKeys.ownerDetail(variables.eventId), transformed);
      } else {
        queryClient.invalidateQueries({ queryKey: eventKeys.ownerDetail(variables.eventId) });
      }
      queryClient.invalidateQueries({ queryKey: eventKeys.detail(variables.eventId) });
      queryClient.invalidateQueries({ queryKey: eventKeys.lists() });
      queryClient.invalidateQueries({ queryKey: eventKeys.users() });
    },
    onError: (error) => {
      console.error("[useUpdateEvent] Failed:", {
        message: error.response?.data?.message || error.message,
        status: error.response?.status,
      });
    },
  });
}

//Delete event (PROTECTED)
export function useDeleteEvent() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteEventApi,
    ...MUTATION_RETRY_CONFIG,
    onSuccess: (data, eventId) => {
      if (IS_DEV) console.log("[useDeleteEvent] Event deleted:", { eventId });

      // Remove from cache
      queryClient.removeQueries({ queryKey: eventKeys.detail(eventId) });
      queryClient.removeQueries({ queryKey: eventKeys.ownerDetail(eventId) });

      // Invalidate lists to refetch
      queryClient.invalidateQueries({ queryKey: eventKeys.lists() });
      queryClient.invalidateQueries({ queryKey: eventKeys.users() });
    },
    onError: (error, eventId) => {
      console.error("[useDeleteEvent] Failed:", {
        eventId,
        message: error.response?.data?.message || error.message,
        status: error.response?.status,
      });
    },
  });
}

// UTILITY HOOKS

// Check if current user owns the event.
// NOTE: this reads the PUBLIC event, whose owner id is going away (contract: organizerId is not in the public view),
// so do not rely on it for authorization; the server decides. It now compares organizerId (it used userId, which
// the form-shaped event never had, so it was always false).
export function useIsEventOwner(eventId) {
  const { user } = useAuth();
  const { data: event } = useEvent(eventId, {
    enabled: !!eventId,
  });

  if (!eventId || !event || !user) return false;

  return isEventOwner(event, user);
}
