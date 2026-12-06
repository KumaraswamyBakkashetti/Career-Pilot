import { useEffect, useRef, useState } from "react";
import { samplesToPcmWav, toPcmWav } from "./interviewAudio";

const MAX_SECONDS = 120;
export type VoiceStatus =
  "idle" | "speaking" | "requesting" | "recording" | "processing";

export function InterviewRecorder({
  disabled,
  onRecording,
  onFile,
  questionText,
  autoStart = false,
  onSessionStart,
  onAbort,
  onStatusChange,
  onLiveFile,
  onLevelChange,
  onLiveError,
  finishRequested = 0,
  startDelay = 0,
}: {
  disabled: boolean;
  onRecording: (active: boolean) => void;
  onFile: (file: File) => void;
  questionText?: string;
  autoStart?: boolean;
  onSessionStart?: () => void;
  onAbort?: () => void;
  onStatusChange?: (status: VoiceStatus) => void;
  onLiveFile?: (file: File) => Promise<void>;
  onLevelChange?: (level: number) => void;
  onLiveError?: () => void;
  finishRequested?: number;
  startDelay?: number;
}) {
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [error, setError] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const silenceTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const speechTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const monitor = useRef<AudioContext | null>(null);
  const speaking = useRef(false);
  const liveBusy = useRef(false);
  const mounted = useRef(true);
  const active = status !== "idle";

  useEffect(() => {
    onStatusChange?.(status);
  }, [onStatusChange, status]);

  useEffect(() => {
    if (finishRequested > 0 && recorder.current?.state === "recording")
      recorder.current.stop();
  }, [finishRequested]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
      if (silenceTimer.current) clearInterval(silenceTimer.current);
      if (speechTimer.current) clearTimeout(speechTimer.current);
      if (monitor.current) void monitor.current.close();
      if (speaking.current) {
        speaking.current = false;
        window.speechSynthesis?.cancel();
      }
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach((track) => track.stop());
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
        "Microphone recording is unavailable in this browser. You can upload a WAV file instead.",
      );
      setStatus("idle");
      onRecording(false);
      onAbort?.();
      return;
    }
    setStatus("requesting");
    onRecording(true);
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = media;
      const instance = new MediaRecorder(media);
      recorder.current = instance;
      const chunks: Blob[] = [];
      const liveSamples: Float32Array[] = [];
      let failed = false;
      let liveTask: Promise<void> = Promise.resolve();
      instance.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      instance.onerror = () => {
        failed = true;
      };
      instance.onstop = async () => {
        if (timer.current) clearTimeout(timer.current);
        if (silenceTimer.current) clearInterval(silenceTimer.current);
        if (monitor.current) void monitor.current.close();
        monitor.current = null;
        media.getTracks().forEach((track) => track.stop());
        stream.current = null;
        recorder.current = null;
        onLevelChange?.(0);
        if (!mounted.current) return;
        setStatus("processing");
        try {
          if (failed || !chunks.length) throw new Error("Recording failed");
          const file = await toPcmWav(
            new Blob(chunks, { type: instance.mimeType }),
          );
          await liveTask;
          if (mounted.current) onFile(file);
        } catch {
          if (mounted.current)
            setError(
              "Could not prepare the recording. Please try again or upload a WAV file.",
            );
          onAbort?.();
        } finally {
          if (mounted.current) {
            setStatus("idle");
            onRecording(false);
          }
        }
      };
      instance.start();
      setStatus("recording");
      if (questionText) {
        // Only end on silence after speech has been heard; a manual finish remains available.
        try {
          const audio = new AudioContext();
          monitor.current = audio;
          const input = audio.createMediaStreamSource(media);
          const analyser = audio.createAnalyser();
          analyser.fftSize = 1024;
          input.connect(analyser);
          if (onLiveFile) {
            // Capture raw PCM, since an incomplete MediaRecorder container may not decode.
            const processor = audio.createScriptProcessor(4096, 1, 1);
            const mute = audio.createGain();
            mute.gain.value = 0;
            input.connect(processor);
            processor.connect(mute);
            mute.connect(audio.destination);
            let lastPreview = Date.now();
            processor.onaudioprocess = (event) => {
              if (instance.state !== "recording") return;
              liveSamples.push(
                new Float32Array(event.inputBuffer.getChannelData(0)),
              );
              if (Date.now() - lastPreview < 2500 || liveBusy.current) return;
              lastPreview = Date.now();
              liveBusy.current = true;
              const snapshot = [...liveSamples];
              liveTask = samplesToPcmWav(snapshot, audio.sampleRate)
                .then((file) =>
                  mounted.current ? onLiveFile(file) : undefined,
                )
                .catch(() => {
                  if (mounted.current) onLiveError?.();
                })
                .finally(() => {
                  liveBusy.current = false;
                });
            };
          }
          const samples = new Float32Array(analyser.fftSize);
          let lastSpeech = 0;
          let noiseFloor = 0.006;
          const started = Date.now();
          silenceTimer.current = setInterval(() => {
            analyser.getFloatTimeDomainData(samples);
            let sum = 0;
            samples.forEach((sample) => {
              sum += sample * sample;
            });
            const now = Date.now();
            const level = Math.sqrt(sum / samples.length);
            onLevelChange?.(Math.min(1, level * 12));
            if (!lastSpeech && now - started < 800) {
              noiseFloor = Math.min(0.018, Math.max(noiseFloor, level));
            }
            if (level > Math.max(0.012, noiseFloor * 2)) lastSpeech = now;
            if (
              lastSpeech &&
              now - started >= 3000 &&
              now - lastSpeech >= 4500 &&
              instance.state === "recording"
            )
              instance.stop();
          }, 100);
        } catch {
          // If voice activity detection is unavailable, the Finish answer button still works.
          if (onLiveFile) onLiveError?.();
          if (monitor.current) void monitor.current.close();
          monitor.current = null;
        }
      }
      timer.current = setTimeout(() => {
        if (instance.state === "recording") instance.stop();
      }, MAX_SECONDS * 1000);
    } catch {
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
      if (mounted.current) {
        setError(
          "Could not access your microphone. Allow microphone access in your browser and try again.",
        );
        setStatus("idle");
        onRecording(false);
        onAbort?.();
      }
    }
  }

  function askQuestion() {
    if (
      !questionText ||
      !window.speechSynthesis ||
      !window.SpeechSynthesisUtterance
    ) {
      setError(
        "Spoken questions are unavailable in this browser. Use the recording or upload option instead.",
      );
      onAbort?.();
      return;
    }
    setError("");
    setStatus("speaking");
    speaking.current = true;
    onRecording(true);
    const utterance = new SpeechSynthesisUtterance(questionText);
    utterance.lang = "en-US";
    utterance.onstart = () => {
      if (speechTimer.current) clearTimeout(speechTimer.current);
    };
    utterance.onend = () => {
      if (speechTimer.current) clearTimeout(speechTimer.current);
      if (!mounted.current || !speaking.current) return;
      speaking.current = false;
      void start();
    };
    utterance.onerror = () => {
      if (speechTimer.current) clearTimeout(speechTimer.current);
      if (!mounted.current || !speaking.current) return;
      speaking.current = false;
      setStatus("idle");
      onRecording(false);
      setError(
        "The question could not be spoken. Check your browser audio and try again.",
      );
      onAbort?.();
    };
    window.speechSynthesis.speak(utterance);
    speechTimer.current = setTimeout(() => {
      if (!mounted.current || !speaking.current) return;
      speaking.current = false;
      window.speechSynthesis.cancel();
      setStatus("idle");
      onRecording(false);
      setError(
        "The browser did not start speaking. Click Start voice interview to try again.",
      );
      onAbort?.();
    }, 5000);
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
            speaking.current = false;
            if (speechTimer.current) clearTimeout(speechTimer.current);
            window.speechSynthesis.cancel();
            setStatus("idle");
            onRecording(false);
            onAbort?.();
          }}
        >
          Cancel question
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
          {questionText ? "Start voice interview" : "🎙 Start recording"}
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
