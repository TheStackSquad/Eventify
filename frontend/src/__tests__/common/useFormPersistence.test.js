// frontend/src/__tests__/common/useFormPersistence.test.js

import { renderHook, act } from "@testing-library/react";

let mockDebounced;
jest.mock("@/utils/hooks/useDebounce", () => ({
  __esModule: true,
  default: (value) => (mockDebounced !== undefined ? mockDebounced : value),
}));

import {
  useFormPersistence,
  readDraft,
  clearDraft,
} from "@/utils/hooks/useFormPersistence";

const KEY = "checkout-draft";
const DAY = 24 * 60 * 60 * 1000;
const read = () => JSON.parse(window.localStorage.getItem(KEY));
const put = (draft) => window.localStorage.setItem(KEY, JSON.stringify(draft));
const hook = (data, options) =>
  renderHook(({ d, o }) => useFormPersistence(d, KEY, o), {
    initialProps: { d: data, o: options },
  });
const setVisibility = (state) =>
  Object.defineProperty(document, "visibilityState", {
    value: state,
    configurable: true,
  });
const setOnline = (value) =>
  Object.defineProperty(window.navigator, "onLine", {
    value,
    configurable: true,
  });

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date("2026-12-02T10:00:00Z"));
  window.localStorage.clear();
  mockDebounced = undefined;
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  setVisibility("visible");
  setOnline(true);
});

describe("readDraft", () => {
  it("returns null when there is no draft", () => {
    expect(readDraft(KEY)).toBeNull();
  });

  it("returns the saved data", () => {
    put({ v: 1, savedAt: Date.now(), data: { name: "Ada" } });
    expect(readDraft(KEY)).toEqual({ name: "Ada" });
  });

  it("drops a draft from another version", () => {
    put({ v: 2, savedAt: Date.now(), data: { name: "Ada" } });
    expect(readDraft(KEY)).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("keeps a draft just under 24 hours old and drops one just over", () => {
    put({ v: 1, savedAt: Date.now() - DAY + 1000, data: { name: "Ada" } });
    expect(readDraft(KEY)).toEqual({ name: "Ada" });
    put({ v: 1, savedAt: Date.now() - DAY - 1000, data: { name: "Ada" } });
    expect(readDraft(KEY)).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("returns null for text that is not JSON", () => {
    window.localStorage.setItem(KEY, "not json");
    expect(readDraft(KEY)).toBeNull();
  });
});

describe("clearDraft", () => {
  it("removes the draft", () => {
    put({ v: 1, savedAt: Date.now(), data: { name: "Ada" } });
    clearDraft(KEY);
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("does not throw when storage is blocked", () => {
    jest.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => clearDraft(KEY)).not.toThrow();
  });
});

describe("saving", () => {
  it.each([
    [{ name: "", phone: "", country: "Nigeria" }],
    [{ name: "", count: 0, agree: false }],
  ])("never saves a form that holds only defaults: %p", (data) => {
    const { result } = hook(data);
    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(result.current.saveStatus).toBe("idle");
  });

  it("saves a form with real input, then goes back to idle", () => {
    const { result } = hook({ name: "Ada", country: "Nigeria" });
    expect(read()).toMatchObject({
      v: 1,
      data: { name: "Ada", country: "Nigeria" },
    });
    expect(result.current.saveStatus).toBe("saved");
    expect(result.current.isSaved).toBe(true);
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(result.current.saveStatus).toBe("idle");
  });

  it("does not save while disabled", () => {
    hook({ name: "Ada" }, { enabled: false });
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("does not rewrite data that has not changed, and writes again when it does", () => {
    const setItem = jest.spyOn(Storage.prototype, "setItem");
    const { rerender } = hook({ name: "Ada" });
    rerender({ d: { name: "Ada" }, o: undefined });
    expect(setItem).toHaveBeenCalledTimes(1);
    rerender({ d: { name: "Ada Obi" }, o: undefined });
    expect(setItem).toHaveBeenCalledTimes(2);
    expect(read().data.name).toBe("Ada Obi");
  });

  it("reports a failed save and keeps working", () => {
    jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const { result } = hook({ name: "Ada" });
    expect(result.current.hasError).toBe(true);
    expect(result.current.saveStatus).toBe("error");
    expect(warn).toHaveBeenCalledWith("Draft save failed:", expect.any(Error));
  });
});

describe("saving before the tab goes away", () => {
  // The debounced copy is stale (empty); the live form has the last keystrokes.
  beforeEach(() => {
    mockDebounced = { name: "" };
  });

  it("saves the live form when the page is hidden (pagehide)", () => {
    hook({ name: "Typing" });
    expect(window.localStorage.getItem(KEY)).toBeNull();
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(read().data.name).toBe("Typing");
  });

  it("saves when the tab becomes hidden, not when it becomes visible", () => {
    hook({ name: "Typing" });
    setVisibility("visible");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(window.localStorage.getItem(KEY)).toBeNull();
    setVisibility("hidden");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(read().data.name).toBe("Typing");
  });

  it("flush() saves immediately", () => {
    const { result } = hook({ name: "Typing" });
    act(() => result.current.flush());
    expect(read().data.name).toBe("Typing");
  });
});

describe("clearData and connection status", () => {
  it("clearData removes the draft and allows the same data to be saved again", () => {
    const { result } = hook({ name: "Ada" });
    expect(read()).not.toBeNull();
    act(() => result.current.clearData());
    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(result.current.saveStatus).toBe("idle");
    act(() => result.current.flush());
    expect(read().data.name).toBe("Ada");
  });

  it("follows the browser's online and offline events", () => {
    setOnline(false);
    const { result } = hook({ name: "Ada" });
    expect(result.current.isOffline).toBe(true);
    setOnline(true);
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(result.current.isOffline).toBe(false);
  });
});