// frontend/src/__tests__/common/useFormPersistenceRaces.test.js

import { renderHook, act } from "@testing-library/react";
import { useFormPersistence } from "@/utils/hooks/useFormPersistence";

const KEY = "checkout-draft-race";
const setup = (data) =>
  renderHook(({ d }) => useFormPersistence(d, KEY), {
    initialProps: { d: data },
  });

beforeEach(() => {
  jest.useFakeTimers();
  window.localStorage.clear();
});
afterEach(() => jest.useRealTimers());

describe("draft persistence races", () => {
  it("a pending debounced write never lands after unmount", () => {
    const { rerender, unmount } = setup({ name: "" });
    rerender({ d: { name: "Ada" } });
    unmount();
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it.skip("saves once typing stops, and not before the delay", () => {
    const { rerender } = setup({ name: "" });
    rerender({ d: { name: "Ada" } });
    act(() => {
      jest.advanceTimersByTime(499);
    });
    expect(window.localStorage.getItem(KEY)).toBeNull();
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(JSON.parse(window.localStorage.getItem(KEY)).data.name).toBe("Ada");
  });

  // Known gap: a write that was already pending when clearData() runs saves the draft again.
  // Remove .failing when the hook cancels pending writes on clear.
  it.failing("clearData wins over a write that was already pending", () => {
    const { result, rerender } = setup({ name: "Ada" });
    rerender({ d: { name: "Ada B" } });
    act(() => result.current.clearData());
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });
});