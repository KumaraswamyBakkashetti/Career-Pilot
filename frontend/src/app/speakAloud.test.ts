import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { speakAloud } from "./speakAloud";

type Fake = {
  text: string;
  onstart: () => void;
  onend: () => void;
  onerror: () => void;
};
let spoken: Fake[];
const cancel = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  spoken = [];
  vi.stubGlobal(
    "SpeechSynthesisUtterance",
    class {
      constructor(public text: string) {}
    },
  );
  vi.stubGlobal("speechSynthesis", {
    speak: (utterance: Fake) => spoken.push(utterance),
    cancel,
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("speaks one sentence at a time and keeps names like Node.js whole", () => {
  const done = vi.fn();
  speakAloud("Hello. Why did you pick Node.js?", done);
  expect(spoken.map((item) => item.text)).toEqual(["Hello."]);
  spoken[0]!.onend();
  expect(spoken[1]!.text).toBe("Why did you pick Node.js?");
  expect(done).not.toHaveBeenCalled();
  spoken[1]!.onend();
  expect(done).toHaveBeenCalledTimes(1);
});

it("continues when speech never starts or never reports its end", () => {
  const silent = vi.fn();
  speakAloud("Hello.", silent);
  vi.advanceTimersByTime(3000);
  expect(silent).toHaveBeenCalledTimes(1);
  const stuck = vi.fn();
  speakAloud("Hello.", stuck);
  spoken[1]!.onstart();
  vi.advanceTimersByTime(3000);
  expect(stuck).not.toHaveBeenCalled();
  vi.advanceTimersByTime(10_000);
  expect(stuck).toHaveBeenCalledTimes(1);
  // Cancelling makes browsers report an error; that must not continue twice.
  spoken[1]!.onerror();
  expect(stuck).toHaveBeenCalledTimes(1);
});

it("does not continue after being stopped", () => {
  const done = vi.fn();
  speakAloud("Hello.", done)();
  spoken[0]!.onend();
  vi.advanceTimersByTime(60_000);
  expect(done).not.toHaveBeenCalled();
  expect(cancel).toHaveBeenCalled();
});
