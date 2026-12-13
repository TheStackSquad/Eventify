// frontend/src/__tests__/events/useEventSubmission.test.js
// E7 (the uploaded image reaches the payload), image cleanup safety, and the create-mode validator bug.
import { renderHook, act } from "@testing-library/react";

jest.mock("@/utils/hooks/useEvents", () => ({
  useCreateEvent: () => ({ mutateAsync: global.__createMutate }),
  useUpdateEvent: () => ({ mutateAsync: global.__updateMutate }),
}));
jest.mock("@/app/events/create-events/services/eventServices", () => ({
  handleImageUpload: (...a) => global.__upload(...a),
  deleteImage: (...a) => global.__deleteImage(...a),
  validateEventForm: (...a) => global.__validate(...a),
}));
jest.mock("@/components/common/toast/toastAlert", () => ({
  __esModule: true,
  default: { success: (...a) => global.__toastSuccess(...a), error: (...a) => global.__toastError(...a) },
}));
jest.mock("@/utils/constants/globalConstants", () => ({ ROUTES: { BASE: "/" } }));
jest.mock("@/utils/constants/errorMessages", () => ({
  ERROR_MESSAGES: { AUTH_REQUIRED: "Please sign in." },
  SUCCESS_MESSAGES: { EVENT_UPDATED: "Saved", EVENT_CREATED: "Created" },
}));
jest.mock("@/components/create-events/constants/formConfig", () => ({ INITIAL_FORM_DATA: { eventTitle: "" } }));

const useEventSubmission = require("@/app/events/create-events/hooks/useEventSubmission").default;

const NEW_URL = "https://abc.public.blob.vercel-storage.com/users/u/events/e/new-AbC.jpg";
const OLD_URL = "https://abc.public.blob.vercel-storage.com/users/u/events/e/old-XyZ.jpg";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";

const baseForm = (over = {}) => ({
  organizerId: "o1", eventTitle: "T", eventDescription: "D", category: "Music", eventType: "physical",
  startDate: "2027-01-16", startTime: "18:00", endDate: "2027-01-17", endTime: "01:00", timezone: "Africa/Lagos",
  venueName: "V", venueAddress: "A", city: "C", state: "S",
  tickets: [{ id: "a", tierName: "GA", price: 5000, quantity: 10 }],
  eventImage: OLD_URL, eventImageFile: null, ...over,
});
const newFile = () => new File([Uint8Array.from([255, 216, 255])], "poster.jpg", { type: "image/jpeg" });

let router, setErrors, setFormData;
beforeEach(() => {
  global.__createMutate = jest.fn().mockResolvedValue({ id: EVENT_ID });
  global.__updateMutate = jest.fn().mockResolvedValue({ id: EVENT_ID, eventImage: NEW_URL });
  global.__upload = jest.fn().mockResolvedValue(NEW_URL);
  global.__deleteImage = jest.fn().mockResolvedValue({ success: true });
  global.__validate = jest.fn().mockReturnValue({ isValid: true, errors: [], errorMap: {} });
  global.__toastSuccess = jest.fn();
  global.__toastError = jest.fn();
  router = { push: jest.fn() };
  setErrors = jest.fn();
  setFormData = jest.fn();
});

const submit = async (eventId, form, initialData = null, userId = "u1") => {
  const { result } = renderHook(() => useEventSubmission(eventId, userId, setFormData, setErrors, router, initialData));
  await act(async () => {
    await result.current.handleSubmit(form);
  });
};

describe("guards", () => {
  it("refuses an 'undefined' event id and a missing user, before any request", async () => {
    await submit("undefined", baseForm());
    await submit(EVENT_ID, baseForm(), null, null);
    expect(global.__updateMutate).not.toHaveBeenCalled();
    expect(global.__upload).not.toHaveBeenCalled();
    expect(global.__toastError).toHaveBeenCalledTimes(2);
  });

  it("stops on a validation failure: shows the errors, uploads nothing", async () => {
    global.__validate.mockReturnValue({ isValid: false, errors: ["Title is required"], errorMap: { eventTitle: "Title is required" } });
    await submit(null, baseForm({ eventImageFile: newFile() }));
    expect(setErrors).toHaveBeenCalledWith({ eventTitle: "Title is required" });
    expect(global.__upload).not.toHaveBeenCalled();
    expect(global.__createMutate).not.toHaveBeenCalled();
  });

  it("create mode validates WITHOUT an original (it used to pass the blank form as 'initialData')", async () => {
    const initial = { tickets: [{ id: "a", price: 1, soldCount: 3 }] };
    await submit(null, baseForm({ eventImage: null, eventImageFile: newFile() }), initial);
    expect(global.__validate.mock.calls[0][1]).toBeNull();
    await submit(EVENT_ID, baseForm(), initial);
    expect(global.__validate.mock.calls[1][1]).toEqual(initial);
  });
});

describe("E7: the uploaded image reaches the payload", () => {
  it("create: the payload carries the uploaded URL, and nothing is deleted", async () => {
    await submit(null, baseForm({ eventImage: null, eventImageFile: newFile() }));
    expect(global.__upload).toHaveBeenCalledWith(expect.anything(), "new");
    expect(global.__createMutate.mock.calls[0][0].eventImage).toBe(NEW_URL);
    expect(global.__createMutate.mock.calls[0][0].startDate).toBe("2027-01-16T18:00:00+01:00");
    expect(global.__deleteImage).not.toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith("/");
  });

  it("E6: create sends no tier ids; update keeps real ids and drops form-only keys", async () => {
    const REAL = "33333333-3333-4333-8333-333333333331";
    const tiers = [
      { id: REAL, tierName: "GA", price: 5000, quantity: 10 },
      { id: "temp-1700000000000", tierName: "New", price: 7000, quantity: 5 },
    ];
    await submit(null, baseForm({ tickets: tiers }));
    global.__createMutate.mock.calls[0][0].tickets.forEach((t) => expect(t.id).toBeUndefined());
    await submit(EVENT_ID, baseForm({ tickets: tiers }), { eventImage: OLD_URL, tickets: [] });
    const sent = global.__updateMutate.mock.calls[0][0].updates.tickets;
    expect(sent[0].id).toBe(REAL);
    expect(sent[1].id).toBeUndefined();
  });

  it("create without a new file sends the form's own image and uploads nothing", async () => {
    await submit(null, baseForm());
    expect(global.__upload).not.toHaveBeenCalled();
    expect(global.__createMutate.mock.calls[0][0].eventImage).toBe(OLD_URL);
  });
});

describe("edit: old image is only deleted once the server has the new one", () => {
  const initial = { eventImage: OLD_URL, tickets: [] };

  it("server applied the new image: the OLD blob is deleted, the new one kept", async () => {
    await submit(EVENT_ID, baseForm({ eventImageFile: newFile() }), initial);
    expect(global.__updateMutate.mock.calls[0][0].updates.eventImage).toBe(NEW_URL);
    expect(global.__deleteImage).toHaveBeenCalledTimes(1);
    expect(global.__deleteImage).toHaveBeenCalledWith(OLD_URL);
    expect(global.__toastSuccess).toHaveBeenCalled();
  });

  it("server did NOT apply it: the unused NEW upload is deleted, the old image stays, and the user is told", async () => {
    global.__updateMutate.mockResolvedValue({ id: EVENT_ID, eventImage: OLD_URL });
    await submit(EVENT_ID, baseForm({ eventImageFile: newFile() }), initial);
    expect(global.__deleteImage).toHaveBeenCalledTimes(1);
    expect(global.__deleteImage).toHaveBeenCalledWith(NEW_URL);
    expect(global.__toastError).toHaveBeenCalled();
    expect(global.__toastSuccess).not.toHaveBeenCalled();
  });

  it("update fails after the upload: the new upload is rolled back", async () => {
    global.__updateMutate.mockRejectedValue({ response: { data: { message: "locked" } } });
    await submit(EVENT_ID, baseForm({ eventImageFile: newFile() }), initial);
    expect(global.__deleteImage).toHaveBeenCalledWith(NEW_URL);
    expect(global.__toastError).toHaveBeenCalledWith("locked");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("the event is saved but navigation throws: the new image is NOT deleted", async () => {
    router.push.mockImplementation(() => {
      throw new Error("router exploded");
    });
    await submit(EVENT_ID, baseForm({ eventImageFile: newFile() }), initial);
    expect(global.__deleteImage).not.toHaveBeenCalledWith(NEW_URL);
  });

  it("no new image: nothing is deleted and the success toast shows", async () => {
    await submit(EVENT_ID, baseForm(), initial);
    expect(global.__upload).not.toHaveBeenCalled();
    expect(global.__deleteImage).not.toHaveBeenCalled();
    expect(global.__toastSuccess).toHaveBeenCalled();
  });
});

describe("create failure", () => {
  it("rolls back a fresh upload when create fails", async () => {
    global.__createMutate.mockRejectedValue(new Error("boom"));
    await submit(null, baseForm({ eventImage: null, eventImageFile: newFile() }));
    expect(global.__deleteImage).toHaveBeenCalledWith(NEW_URL);
    expect(global.__toastError).toHaveBeenCalledWith("boom");
  });

  it("an upload failure shows its message and creates nothing", async () => {
    global.__upload.mockRejectedValue(new Error("Image size exceeds 5MB limit"));
    await submit(null, baseForm({ eventImage: null, eventImageFile: newFile() }));
    expect(global.__createMutate).not.toHaveBeenCalled();
    expect(global.__toastError).toHaveBeenCalledWith("Image size exceeds 5MB limit");
  });
});
