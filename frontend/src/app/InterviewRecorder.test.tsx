import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

it("sends a PCM preview before stopping and waits before final submission", async () => {
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi
        .fn()
        .mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }),
    },
  });
  let processAudio!: (event: {
    inputBuffer: { getChannelData: () => Float32Array };
  }) => void;
  class Audio {
    sampleRate = 16000;
    destination = {};
    createMediaStreamSource() {
      return { connect() {} };
    }
    createAnalyser() {
      return { fftSize: 0, getFloatTimeDomainData() {} };
    }
    createScriptProcessor() {
      return {
        connect() {},
        set onaudioprocess(fn: typeof processAudio) {
          processAudio = fn;
        },
      };
    }
    createGain() {
      return { gain: { value: 1 }, connect() {} };
    }
    close() {
      return Promise.resolve();
    }
  }
  vi.stubGlobal("AudioContext", Audio);
  vi.stubGlobal("OfflineAudioContext", class {});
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
      this.ondataavailable?.({ data: new Blob(["final"]) });
      this.onstop?.();
    }
  }
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  class Utterance {
    onend: (() => void) | null = null;
    onstart: (() => void) | null = null;
    lang = "";
  }
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
  vi.stubGlobal("speechSynthesis", {
    speak: (u: Utterance) => u.onend?.(),
    cancel: vi.fn(),
  });
  const wav = new File(["wave"], "answer.wav", { type: "audio/wav" });
  vi.mocked(toPcmWav).mockResolvedValue(wav);
  vi.mocked(samplesToPcmWav).mockResolvedValue(wav);
  let finishLive!: () => void;
  const onLiveFile = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finishLive = resolve;
      }),
  );
  const onFile = vi.fn();
  let now = 1000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  render(
    <InterviewRecorder
      disabled={false}
      questionText="Tell me about yourself?"
      onRecording={vi.fn()}
      onFile={onFile}
      onLiveFile={onLiveFile}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Start voice interview" }),
  );
  await screen.findByRole("button", { name: "Done speaking" });
  now += 2600;
  processAudio({
    inputBuffer: { getChannelData: () => new Float32Array([0.1, 0.2]) },
  });
  await waitFor(() => expect(onLiveFile).toHaveBeenCalledWith(wav));
  expect(samplesToPcmWav).toHaveBeenCalledWith(
    [expect.any(Float32Array)],
    16000,
  );
  fireEvent.click(screen.getByRole("button", { name: "Done speaking" }));
  expect(onFile).not.toHaveBeenCalled();
  finishLive();
  await waitFor(() => expect(onFile).toHaveBeenCalledWith(wav));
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

it("commits live transcript chunks across pauses without re-transcribing prior audio", async () => {
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi
        .fn()
        .mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }),
    },
  });
  let processAudio!: (event: {
    inputBuffer: { getChannelData: () => Float32Array };
  }) => void;
  let onTick!: () => void;
  const origSetInterval = globalThis.setInterval;
  vi.spyOn(globalThis, "setInterval").mockImplementation(((
    fn: TimerHandler,
    ms?: number,
  ) => {
    if (ms === 100 && typeof fn === "function") {
      onTick = fn as () => void;
      return 1 as unknown as ReturnType<typeof setInterval>;
    }
    return origSetInterval(fn, ms);
  }) as typeof setInterval);
  vi.spyOn(globalThis, "clearInterval").mockImplementation(() => {});

  let sampleLevel = 0.05;
  class Audio {
    sampleRate = 16000;
    destination = {};
    createMediaStreamSource() {
      return { connect() {} };
    }
    createAnalyser() {
      return {
        fftSize: 4,
        getFloatTimeDomainData(buf: Float32Array) {
          buf.fill(sampleLevel);
        },
      };
    }
    createScriptProcessor() {
      return {
        connect() {},
        set onaudioprocess(fn: typeof processAudio) {
          processAudio = fn;
        },
      };
    }
    createGain() {
      return { gain: { value: 1 }, connect() {} };
    }
    close() {
      return Promise.resolve();
    }
  }
  vi.stubGlobal("AudioContext", Audio);
  vi.stubGlobal("OfflineAudioContext", class {});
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
      this.ondataavailable?.({ data: new Blob(["final"]) });
      this.onstop?.();
    }
  }
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  class Utterance {
    onend: (() => void) | null = null;
    onstart: (() => void) | null = null;
    lang = "";
  }
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
  vi.stubGlobal("speechSynthesis", {
    speak: (u: Utterance) => u.onend?.(),
    cancel: vi.fn(),
  });
  const wav = new File(["wave"], "answer.wav", { type: "audio/wav" });
  vi.mocked(samplesToPcmWav).mockResolvedValue(wav);
  const onLiveFile = vi
    .fn()
    .mockResolvedValueOnce("First sentence")
    .mockResolvedValueOnce("second sentence");
  const onLiveTranscript = vi.fn();
  let now = 1000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  render(
    <InterviewRecorder
      disabled={false}
      questionText="Tell me about yourself?"
      onRecording={vi.fn()}
      onFile={vi.fn()}
      onLiveFile={onLiveFile}
      onLiveTranscript={onLiveTranscript}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Start voice interview" }),
  );
  await screen.findByRole("button", { name: "Done speaking" });
  // Simulate speech, then accumulate 3 chunks during pause before crossing the 1500ms preview interval.
  now += 500;
  onTick();
  sampleLevel = 0.0;
  for (let i = 0; i < 3; i++) {
    now += 100;
    processAudio({
      inputBuffer: { getChannelData: () => new Float32Array([0.1]) },
    });
  }
  now += 1200;
  processAudio({
    inputBuffer: { getChannelData: () => new Float32Array([0.1]) },
  });
  await waitFor(() =>
    expect(onLiveTranscript).toHaveBeenCalledWith("First sentence"),
  );
  expect(vi.mocked(samplesToPcmWav).mock.calls[0]?.[0]).toHaveLength(4);
  // Next speech chunk should only transcribe the 5th chunk, appended to "First sentence".
  now += 1600;
  processAudio({
    inputBuffer: { getChannelData: () => new Float32Array([0.2]) },
  });
  await waitFor(() =>
    expect(onLiveTranscript).toHaveBeenCalledWith(
      "First sentence second sentence",
    ),
  );
  expect(vi.mocked(samplesToPcmWav).mock.calls[1]?.[0]).toHaveLength(1);
});
