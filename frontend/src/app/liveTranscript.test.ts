import { expect, it, vi } from "vitest";
import { LiveTranscriber, SpeechDetector } from "./liveTranscript";

const RATE = 1000;
const TENTH = RATE / 10;

function setup(replies: (string | null)[]) {
  const transcribe = vi.fn(
    async (chunks: Float32Array[]): Promise<string | null> => {
      void chunks;
      return replies.shift() ?? null;
    },
  );
  const onText = vi.fn();
  const onUnavailable = vi.fn();
  const live = new LiveTranscriber(RATE, { transcribe, onText, onUnavailable });
  const say = async (seconds: number, level: number) => {
    for (let index = 0; index < Math.round(seconds * 10); index++) {
      live.push(new Float32Array(TENTH).fill(level));
      await new Promise((resolve) => setTimeout(resolve));
    }
  };
  const sent = (call: number) =>
    transcribe.mock.calls[call]![0].reduce(
      (total, chunk) => total + chunk.length,
      0,
    ) / RATE;
  return { live, say, sent, transcribe, onText, onUnavailable };
}

it("does not transcribe silence", async () => {
  const { say, transcribe } = setup([]);
  await say(6, 0.001);
  expect(transcribe).not.toHaveBeenCalled();
});

it("settles a phrase at a pause and never sends or changes it again", async () => {
  const { say, sent, onText, transcribe } = setup([
    "I built...",
    "I built an API.",
    "It uses",
  ]);
  await say(1.5, 0.1);
  expect(onText).toHaveBeenLastCalledWith("", "I built");
  await say(0.8, 0.001);
  expect(onText).toHaveBeenLastCalledWith("I built an API.", "");
  await say(1.2, 0.1);
  expect(onText).toHaveBeenLastCalledWith("I built an API.", "It uses");
  expect(transcribe).toHaveBeenCalledTimes(3);
  // Only the new phrase and a short lead-in are sent, not the whole recording.
  expect(sent(2)).toBeLessThan(2);
});

it("keeps shown words when a request fails, and sends that audio again", async () => {
  const { say, sent, onText, onUnavailable } = setup([
    "Hello",
    null,
    "Hello there everyone",
  ]);
  await say(2.4, 0.1);
  expect(onText).toHaveBeenCalledTimes(1);
  await say(1.7, 0.1);
  expect(onText).toHaveBeenLastCalledWith("", "Hello there everyone");
  expect(sent(2)).toBeGreaterThan(sent(1));
  expect(onUnavailable).not.toHaveBeenCalled();
});

it("reports that live text is unavailable only after repeated failures", async () => {
  const { say, onUnavailable } = setup([null, null, null, null]);
  await say(2.6, 0.1);
  expect(onUnavailable).not.toHaveBeenCalled();
  await say(4, 0.1);
  expect(onUnavailable).toHaveBeenCalledTimes(1);
});

it("splits long unbroken speech at its quietest moment", async () => {
  const { say, sent, transcribe } = setup(Array(40).fill("words"));
  await say(9, 0.1);
  await say(0.1, 0.03);
  await say(6, 0.1);
  const lengths = transcribe.mock.calls.map((_, index) => sent(index));
  expect(Math.max(...lengths)).toBeLessThan(15);
  expect(lengths).toContainEqual(expect.closeTo(9.1, 5));
});

it("ignores a reply that arrives after recording stops", async () => {
  const { live, say, onText } = setup([]);
  void live.stop();
  await say(3, 0.1);
  expect(onText).not.toHaveBeenCalled();
});

it("treats steady background noise as silence but still hears speech over it", () => {
  const detector = new SpeechDetector();
  for (let index = 0; index < 50; index++) detector.hears(0.008);
  expect(detector.hears(0.008)).toBe(false);
  expect(detector.hears(0.06)).toBe(true);
});
