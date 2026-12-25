import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InterviewRecorder } from "./InterviewRecorder";
import { samplesToPcmWav, toPcmWav } from "./interviewAudio";

vi.mock("./interviewAudio", () => ({
  toPcmWav: vi.fn(),
  samplesToPcmWav: vi.fn(),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("records, stops the microphone, and returns a WAV file", async () => {
  const stopTrack = vi.fn();
  const stream = { getTracks: () => [{ stop: stopTrack }] };
  const getUserMedia = vi.fn().mockResolvedValue(stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("AudioContext", class {});
  vi.stubGlobal("OfflineAudioContext", class {});
  class FakeRecorder {
    state = "inactive";
    mimeType = "audio/webm";
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: (() => void) | null = null;
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["sample"]) });
      this.onstop?.();
    }
  }
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  const wav = new File(["wave"], "interview-answer.wav", { type: "audio/wav" });
  vi.mocked(toPcmWav).mockResolvedValue(wav);
  const onFile = vi.fn();
  const onRecording = vi.fn();
  const { rerender } = render(
    <InterviewRecorder
      disabled={false}
      onFile={onFile}
      onRecording={onRecording}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Start recording/ }));
  await screen.findByRole("button", { name: /Stop recording/ });
  rerender(
    <InterviewRecorder
      disabled={false}
      onFile={onFile}
      onRecording={onRecording}
      finishRequested={1}
    />,
  );
  await waitFor(() => expect(onFile).toHaveBeenCalledWith(wav));
  expect(stopTrack).toHaveBeenCalled();
  expect(onRecording).toHaveBeenLastCalledWith(false);
});

it("reports microphone permission failure", async () => {
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi.fn().mockRejectedValue(new Error("denied")),
    },
  });
  vi.stubGlobal("MediaRecorder", class {});
  vi.stubGlobal("AudioContext", class {});
  vi.stubGlobal("OfflineAudioContext", class {});
  render(
    <InterviewRecorder
      disabled={false}
      onFile={vi.fn()}
      onRecording={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Start recording/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Allow microphone access",
  );
});

it("speaks the question before listening and completes the answer", async () => {
  const stopTrack = vi.fn();
  const getUserMedia = vi
    .fn()
    .mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal(
    "AudioContext",
    class {
      close() {
        return Promise.resolve();
      }
    },
  );
  vi.stubGlobal("OfflineAudioContext", class {});
  class FakeUtterance {
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    lang = "";
    constructor(public text: string) {}
  }
  class FakeRecorder {
    state = "inactive";
    mimeType = "audio/webm";
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["audio"]) });
      this.onstop?.();
    }
  }
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
  const speak = vi.fn((value: FakeUtterance) => value);
  vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn() });
  const wav = new File(["wave"], "answer.wav", { type: "audio/wav" });
  vi.mocked(toPcmWav).mockResolvedValue(wav);
  const onFile = vi.fn();
  render(
    <InterviewRecorder
      disabled={false}
      questionText="What is an index?"
      onFile={onFile}
      onRecording={vi.fn()}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Start voice interview" }),
  );
  const utterance = speak.mock.calls[0]?.[0];
  expect(utterance?.text).toBe("What is an index?");
  expect(getUserMedia).not.toHaveBeenCalled();
  utterance?.onend?.();
  fireEvent.click(await screen.findByRole("button", { name: "Finish answer" }));
  await waitFor(() => expect(onFile).toHaveBeenCalledWith(wav));
  expect(stopTrack).toHaveBeenCalled();
});

/** Fakes a browser whose clock, microphone level and captured audio the test controls. */
function fakeBrowser({ voice = true } = {}) {
  let level = 0;
  let tick = () => {};
  let capture: (samples: Float32Array) => void = () => {};
  let now = 1000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const realInterval = globalThis.setInterval;
  vi.spyOn(globalThis, "setInterval").mockImplementation(((
    callback: () => void,
    delay?: number,
  ) => {
    if (delay !== 100) return realInterval(callback, delay);
    tick = callback;
    return 0;
  }) as typeof setInterval);
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi
        .fn()
        .mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }),
    },
  });
  vi.stubGlobal(
    "AudioContext",
    class {
      sampleRate = 16000;
      destination = {};
      createMediaStreamSource() {
        return { connect() {} };
      }
      createAnalyser() {
        return {
          fftSize: 4,
          getFloatTimeDomainData: (wave: Float32Array) => wave.fill(level),
        };
      }
      createScriptProcessor() {
        return {
          connect() {},
          set onaudioprocess(
            handler: (event: {
              inputBuffer: { getChannelData: () => Float32Array };
            }) => void,
          ) {
            capture = (samples) =>
              handler({ inputBuffer: { getChannelData: () => samples } });
          },
        };
      }
      createGain() {
        return { gain: { value: 1 }, connect() {} };
      }
      close() {
        return Promise.resolve();
      }
    },
  );
  vi.stubGlobal("OfflineAudioContext", class {});
  vi.stubGlobal(
    "MediaRecorder",
    class {
      state = "inactive";
      mimeType = "audio/webm";
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["final"]) });
        this.onstop?.();
      }
    },
  );
  vi.stubGlobal("SpeechSynthesisUtterance", class {});
  vi.stubGlobal("speechSynthesis", {
    speak: (utterance: { onend: () => void; onerror: () => void }) =>
      voice ? utterance.onend() : utterance.onerror(),
    cancel: vi.fn(),
  });
  return {
    listen(seconds: number, value: number) {
      level = value;
      for (let index = 0; index < seconds * 10; index++) {
        now += 100;
        act(() => tick());
      }
    },
    capture: (seconds: number, value: number) =>
      capture(new Float32Array(16000 * seconds).fill(value)),
  };
}

const wav = new File(["wave"], "answer.wav", { type: "audio/wav" });

async function record(
  props: Partial<Parameters<typeof InterviewRecorder>[0]> = {},
) {
  const onFile = vi.fn();
  render(
    <InterviewRecorder
      disabled={false}
      questionText="Tell me about yourself?"
      onRecording={vi.fn()}
      onFile={onFile}
      {...props}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Start voice interview" }),
  );
  await screen.findByRole("button", { name: /Done speaking|Finish answer/ });
  // Let the audio analysis that follows recording finish its setup.
  await act(async () => {});
  return onFile;
}

it("shows live text, then submits the browser's own recording once a preview ends", async () => {
  const browser = fakeBrowser();
  vi.mocked(samplesToPcmWav).mockResolvedValue(new File(["part"], "part.wav"));
  vi.mocked(toPcmWav).mockResolvedValue(wav);
  let reply!: (text: string) => void;
  const onLiveFile = vi.fn(
    () => new Promise<string | null>((resolve) => (reply = resolve)),
  );
  const onLiveTranscript = vi.fn();
  const onFile = await record({ onLiveFile, onLiveTranscript });
  browser.capture(1.2, 0.1);
  await waitFor(() => expect(onLiveFile).toHaveBeenCalledTimes(1));
  reply("I build");
  await waitFor(() =>
    expect(onLiveTranscript).toHaveBeenCalledWith("", "I build"),
  );
  browser.capture(1.2, 0.1);
  await waitFor(() => expect(onLiveFile).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole("button", { name: "Done speaking" }));
  await act(async () => {});
  expect(onFile).not.toHaveBeenCalled();
  reply("I build APIs");
  await waitFor(() => expect(onFile).toHaveBeenCalledWith(wav));
  expect(onLiveTranscript).toHaveBeenCalledTimes(1);
});

it("submits the captured samples when the browser recording cannot be decoded", async () => {
  const browser = fakeBrowser();
  vi.mocked(toPcmWav).mockRejectedValue(new Error("undecodable"));
  vi.mocked(samplesToPcmWav).mockResolvedValue(wav);
  const onFile = await record({ onLiveFile: async () => null });
  browser.capture(0.5, 0.1);
  fireEvent.click(screen.getByRole("button", { name: "Done speaking" }));
  await waitFor(() => expect(onFile).toHaveBeenCalledWith(wav));
});

it("counts down during a long pause, and speaking again cancels it", async () => {
  const browser = fakeBrowser();
  vi.mocked(toPcmWav).mockResolvedValue(wav);
  const onHint = vi.fn();
  const onFile = await record({ onHint });
  browser.listen(1, 0.1);
  browser.listen(3, 0);
  expect(onHint).toHaveBeenLastCalledWith({ kind: "finishing", seconds: 2 });
  browser.listen(0.5, 0.1);
  expect(onHint).toHaveBeenLastCalledWith(null);
  browser.listen(4.5, 0);
  expect(onFile).not.toHaveBeenCalled();
  browser.listen(1, 0);
  await waitFor(() => expect(onFile).toHaveBeenCalledWith(wav));
});

it("never ends an answer by itself when that is turned off", async () => {
  const browser = fakeBrowser();
  const onHint = vi.fn();
  const onFile = await record({ onHint, autoFinish: false });
  browser.listen(1, 0.1);
  browser.listen(30, 0);
  expect(onFile).not.toHaveBeenCalled();
  expect(onHint).not.toHaveBeenCalledWith(
    expect.objectContaining({ kind: "finishing" }),
  );
});

it("says when nothing is heard instead of ending the answer", async () => {
  const browser = fakeBrowser();
  const onHint = vi.fn();
  const onFile = await record({ onHint });
  browser.listen(20, 0);
  expect(onHint).toHaveBeenLastCalledWith({ kind: "not-heard" });
  expect(onFile).not.toHaveBeenCalled();
});

it("starts listening even when the browser cannot speak the question", async () => {
  fakeBrowser({ voice: false });
  await record();
  expect(
    screen.getByRole("button", { name: "Finish answer" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
