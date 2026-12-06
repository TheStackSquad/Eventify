// frontend/src/__tests__/common/zzDebugPersistence.test.js

import { renderHook, act } from "@testing-library/react";
import { useFormPersistence } from "@/utils/hooks/useFormPersistence";

it("debug: when does the draft appear?", () => {
  jest.useFakeTimers();
  window.localStorage.clear();
  const { rerender } = renderHook(({ d }) => useFormPersistence(d, "dbg"), {
    initialProps: { d: { name: "" } },
  });
  rerender({ d: { name: "Ada" } });
  const steps = [];
  let elapsed = 0;
  for (const ms of [250, 249, 1, 1, 500]) {
    act(() => {
      jest.advanceTimersByTime(ms);
    });
    elapsed += ms;
    steps.push(
      `${elapsed}ms: ${window.localStorage.getItem("dbg") ? "saved" : "empty"}`,
    );
  }
  console.log(steps.join("\n"));
  jest.useRealTimers();
});