import { useEffect, useRef, useState } from "react";
import { samplesToPcmWav, toPcmWav } from "./interviewAudio";
import { LiveTranscriber, SpeechDetector, loudness } from "./liveTranscript";
import { speakAloud } from "./speakAloud";

export const MAX_ANSWER_SECONDS = 120;
const PAUSE_TO_FINISH_MS = 5000;
const COUNTDOWN_AFTER_MS = 2000;
const NOT_HEARD_AFTER_MS = 8000;
const LAST_PREVIEW_WAIT_MS = 8000;
// A cough or a door is shorter than this; it must not start the end-of-answer countdown.
const MIN_SPEECH_TICKS = 5;

export type VoiceStatus =
  "idle" | "speaking" | "requesting" | "recording" | "processing";

/** What the microphone tells the person speaking, beyond the words themselves. */
export type ListeningHint =
  { kind: "finishing"; seconds: number } | { kind: "not-heard" } | null;

function microphoneMessage(failure: unknown): string {
  const name = failure instanceof Error ? failure.name : "";
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return "No microphone was found. Connect one, then try again.";
  if (name === "NotReadableError")
    return "Another app is using your microphone. Close it, then try again.";
  return "Could not access your microphone. Allow microphone access in your browser and try again.";
}

export function InterviewRecorder({
  disabled,
  onRecording,
  onFile,
  questionText,
  autoStart = false,
  autoFinish = true,
  readAloud = true,
  onSessionStart,
  onAbort,
  onStatusChange,
  onLiveFile,
  onLiveTranscript,
  onElapsedChange,
  onLevelChange,
  onLiveError,
  onHint,
  finishRequested = 0,
  startDelay = 0,
  startLabel = "Start voice interview",
}: {
  disabled: boolean;
  onRecording: (active: boolean) => void;
  onFile: (file: File) => void;
  questionText?: string;
  autoStart?: boolean;
  /** End the answer after a long pause. The finish button always works. */
  autoFinish?: boolean;
  readAloud?: boolean;
  onSessionStart?: () => void;
  onAbort?: () => void;
  onStatusChange?: (status: VoiceStatus) => void;
  /** Transcribe a short piece of the answer. Null means it did not work this time. */
  onLiveFile?: (file: File) => Promise<string | null>;
  /** Settled words never change; the words after them still might. */
  onLiveTranscript?: (settled: string, changing: string) => void;
  onElapsedChange?: (seconds: number) => void;
  onLevelChange?: (level: number) => void;
  onLiveError?: () => void;
  onHint?: (hint: ListeningHint) => void;
  finishRequested?: number;
  startDelay?: number;
  startLabel?: string;
}) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const silenceTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopSpeaking = useRef<(() => void) | null>(null);
  const monitor = useRef<AudioContext | null>(null);
  const processorNode = useRef<ScriptProcessorNode | null>(null);
  const mounted = useRef(true);
  const active = status !== "idle";

  useEffect(() => {
    onStatusChange?.(status);
  }, [onStatusChange, status]);

  useEffect(() => {
    if (finishRequested > 0 && recorder.current?.state === "recording")
      recorder.current.stop();
  }, [finishRequested]);

  function releaseAudio() {
    if (timer.current) clearTimeout(timer.current);
    if (silenceTimer.current) clearInterval(silenceTimer.current);
    processorNode.current?.disconnect?.();
    processorNode.current = null;
    if (monitor.current) void monitor.current.close?.();
    monitor.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopSpeaking.current?.();
      stopSpeaking.current = null;
      if (recorder.current?.state === "recording") recorder.current.stop();
      releaseAudio();
    };
  }, []);

  async function start() {
    setError("");
    if (
      !navigator.mediaDevices?.getUserMedia ||
      !window.MediaRecorder ||
      !window.AudioContext ||
      !window.OfflineAudioContext
    ) {
      setError(
        "Microphone recording is unavailable in this browser. Try a current version of Chrome, Edge or Firefox.",
      );
      setStatus("idle");
      onRecording(false);
      onAbort?.();
      return;
    }
    setStatus("requesting");
    onRecording(true);
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!mounted.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      const instance = new MediaRecorder(media);
      recorder.current = instance;
      const chunks: Blob[] = [];
      const samples: Float32Array[] = [];
      let sampleRate = 16000;
      let live: LiveTranscriber | null = null;
      let failed = false;
      instance.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      instance.onerror = () => {
        failed = true;
      };
      instance.onstop = async () => {
        const lastPreview = live?.stop();
        releaseAudio();
        recorder.current = null;
        if (!mounted.current) return;
        onLevelChange?.(0);
        onHint?.(null);
        setStatus("processing");
        try {
          if (!samples.length && (failed || !chunks.length))
            throw new Error("Recording failed");
          // One model serves both, so let a preview finish, but never wait on a stuck one.
          await Promise.race([
            lastPreview,
            new Promise((resolve) => setTimeout(resolve, LAST_PREVIEW_WAIT_MS)),
          ]);
          let file: File;
          try {
            // The browser's own recording has no gaps, even when the page was busy.
            file = await toPcmWav(
              new Blob(chunks, { type: instance.mimeType }),
            );
          } catch {
            file = await samplesToPcmWav(samples, sampleRate);
          }
          if (mounted.current) onFile(file);
        } catch {
          if (mounted.current) {
            setError("Could not prepare the recording. Please try again.");
            onAbort?.();
          }
        } finally {
          if (mounted.current) {
            setStatus("idle");
            onRecording(false);
          }
        }
      };
      instance.start();
      setStatus("recording");
      onElapsedChange?.(0);
      timer.current = setTimeout(() => {
        if (instance.state === "recording") instance.stop();
      }, MAX_ANSWER_SECONDS * 1000);
      if (!questionText) return;
      try {
        const audio = new AudioContext();
        monitor.current = audio;
        if (audio.state === "suspended") await audio.resume();
        if (instance.state !== "recording") return;
        sampleRate = audio.sampleRate;
        const input = audio.createMediaStreamSource(media);
        const analyser = audio.createAnalyser();
        analyser.fftSize = 1024;
        input.connect(analyser);
        if (onLiveFile) {
          live = new LiveTranscriber(sampleRate, {
            transcribe: async (part) =>
              onLiveFile(await samplesToPcmWav(part, sampleRate)),
            onText: (settled, changing) => {
              if (mounted.current) onLiveTranscript?.(settled, changing);
            },
            onUnavailable: () => {
              if (mounted.current) onLiveError?.();
            },
          });
          // Raw samples are used because an unfinished browser recording may not decode.
          const processor = audio.createScriptProcessor(4096, 1, 1);
          const mute = audio.createGain();
          mute.gain.value = 0;
          processorNode.current = processor;
          input.connect(processor);
          processor.connect(mute);
          mute.connect(audio.destination);
          processor.onaudioprocess = (event) => {
            if (instance.state !== "recording") return;
            const part = new Float32Array(event.inputBuffer.getChannelData(0));
            samples.push(part);
            live?.push(part);
          };
        }
        const wave = new Float32Array(analyser.fftSize);
        const detector = new SpeechDetector();
        const started = Date.now();
        let lastSpeech = 0;
        let speechTicks = 0;
        let shown = "";
        const hint = (value: ListeningHint) => {
          const key = JSON.stringify(value);
          if (key !== shown) onHint?.(value);
          shown = key;
        };
        silenceTimer.current = setInterval(() => {
          analyser.getFloatTimeDomainData(wave);
          const now = Date.now();
          const level = loudness(wave);
          onLevelChange?.(Math.min(1, level * 12));
          onElapsedChange?.(Math.floor((now - started) / 1000));
          if (detector.hears(level)) {
            lastSpeech = now;
            speechTicks += 1;
          }
          if (speechTicks < MIN_SPEECH_TICKS) {
            hint(
              now - started >= NOT_HEARD_AFTER_MS
                ? { kind: "not-heard" }
                : null,
            );
            return;
          }
          const quiet = now - lastSpeech;
          if (!autoFinish || quiet < COUNTDOWN_AFTER_MS) hint(null);
          else if (quiet < PAUSE_TO_FINISH_MS)
            hint({
              kind: "finishing",
              seconds: Math.ceil((PAUSE_TO_FINISH_MS - quiet) / 1000),
            });
          else if (instance.state === "recording") instance.stop();
        }, 100);
      } catch {
        // Without audio analysis the recording and the finish button still work.
        if (onLiveFile) onLiveError?.();
        if (monitor.current) void monitor.current.close?.();
        monitor.current = null;
      }
    } catch (failure) {
      if (!mounted.current) return;
      releaseAudio();
      setError(microphoneMessage(failure));
      setStatus("idle");
      onRecording(false);
      onAbort?.();
    }
  }

  function askQuestion() {
    setError("");
    if (!questionText || !readAloud) {
      void start();
      return;
    }
    setStatus("speaking");
    onRecording(true);
    // The question is also on screen, so listening starts even if no voice is available.
    stopSpeaking.current = speakAloud(questionText, () => {
      stopSpeaking.current = null;
      if (mounted.current) void start();
    });
  }

  useEffect(() => {
    if (!autoStart) return;
    // Delay until after mount so React's development remount can cancel the first attempt.
    const pending = setTimeout(() => askQuestion(), startDelay);
    return () => clearTimeout(pending);
    // A keyed recorder represents one turn; it must only start once for that turn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

  return (
    <div className="interview-recorder">
      {status === "speaking" ? (
        <button
          type="button"
          onClick={() => {
            stopSpeaking.current?.();
            stopSpeaking.current = null;
            void start();
          }}
        >
          Skip to my answer
        </button>
      ) : status === "recording" ? (
        <button type="button" onClick={() => recorder.current?.stop()}>
          {questionText
            ? onLiveFile
              ? "Done speaking"
              : "Finish answer"
            : "■ Stop recording"}
        </button>
      ) : (
        <button
          type="button"
          disabled={disabled || active}
          onClick={() => {
            onSessionStart?.();
            if (questionText) askQuestion();
            else void start();
          }}
        >
          {questionText
            ? autoStart
              ? "Start answering"
              : startLabel
            : "🎙 Start recording"}
        </button>
      )}
      <span role="status">
        {status === "speaking"
          ? "Asking your question…"
          : status === "requesting"
            ? "Waiting for microphone permission…"
            : status === "recording"
              ? questionText
                ? "Listening… pause when you finish."
                : "Recording… stops automatically at 2 minutes."
              : status === "processing"
                ? "Preparing recording…"
                : ""}
      </span>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
