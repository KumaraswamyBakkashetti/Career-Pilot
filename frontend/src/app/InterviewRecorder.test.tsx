import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InterviewRecorder } from "./InterviewRecorder";
import { toPcmWav } from "./interviewAudio";

vi.mock("./interviewAudio", () => ({ toPcmWav: vi.fn() }));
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

it("waits for the local live preview to finish before submitting the final recording", async () => {
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: vi
        .fn()
        .mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }),
    },
  });
  vi.stubGlobal("AudioContext", class {});
  vi.stubGlobal("OfflineAudioContext", class {});
  const instances: FakeRecorder[] = [];
  class FakeRecorder {
    state = "inactive";
    mimeType = "audio/webm";
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    onstop: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor() {
      instances.push(this);
    }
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
  const wav = new File(["wave"], "answer.wav", { type: "audio/wav" });
  vi.mocked(toPcmWav).mockResolvedValue(wav);
  let finishLive!: () => void;
  const onLiveFile = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finishLive = resolve;
      }),
  );
  const onFile = vi.fn();
  render(
    <InterviewRecorder
      disabled={false}
      onRecording={vi.fn()}
      onFile={onFile}
      onLiveFile={onLiveFile}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Start recording/ }));
  await screen.findByRole("button", { name: /Stop recording/ });
  instances[0]!.ondataavailable?.({ data: new Blob(["partial"]) });
  await waitFor(() => expect(onLiveFile).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole("button", { name: /Stop recording/ }));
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
