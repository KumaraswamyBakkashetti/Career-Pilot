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
  onLiveTranscript,
  onElapsedChange,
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
  onLiveFile?: (file: File) => Promise<string | void>;
  onLiveTranscript?: (text: string) => void;
  onElapsedChange?: (seconds: number) => void;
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
  const processorNode = useRef<ScriptProcessorNode | null>(null);
  const muteNode = useRef<GainNode | null>(null);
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
      processorNode.current?.disconnect?.();
      processorNode.current = null;
      muteNode.current?.disconnect?.();
      muteNode.current = null;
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
      let captureSampleRate = 16000;
      let committedOffset = 0;
      let committedText = "";
      let lastSpeech = 0;
      let stopped = false;
      let failed = false;
      let liveTask: Promise<void> = Promise.resolve();
      instance.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      instance.onerror = () => {
        failed = true;
      };
      instance.onstop = async () => {
        stopped = true;
        if (timer.current) clearTimeout(timer.current);
        if (silenceTimer.current) clearInterval(silenceTimer.current);
        processorNode.current?.disconnect?.();
        processorNode.current = null;
        muteNode.current?.disconnect?.();
        muteNode.current = null;
        if (monitor.current) void monitor.current.close();
        monitor.current = null;
        media.getTracks().forEach((track) => track.stop());
        stream.current = null;
        recorder.current = null;
        onLevelChange?.(0);
        onElapsedChange?.(0);
        if (!mounted.current) return;
        setStatus("processing");
        try {
          if (failed || (!chunks.length && !liveSamples.length))
            throw new Error("Recording failed");
          await liveTask;
          let file: File;
          if (liveSamples.length) {
            try {
              file = await samplesToPcmWav(liveSamples, captureSampleRate);
            } catch {
              file = await toPcmWav(
                new Blob(chunks, { type: instance.mimeType }),
              );
            }
          } else {
            file = await toPcmWav(
              new Blob(chunks, { type: instance.mimeType }),
            );
          }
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
          if (audio.state === "suspended") {
            await audio.resume();
          }
          captureSampleRate = audio.sampleRate;
          const input = audio.createMediaStreamSource(media);
          const analyser = audio.createAnalyser();
          analyser.fftSize = 1024;
          input.connect(analyser);
          if (onLiveFile) {
            // Capture raw PCM, since an incomplete MediaRecorder container may not decode.
            const processor = audio.createScriptProcessor(4096, 1, 1);
            const mute = audio.createGain();
            mute.gain.value = 0;
            processorNode.current = processor;
            muteNode.current = mute;
            input.connect(processor);
            processor.connect(mute);
            mute.connect(audio.destination);
            let lastPreviewFinished = Date.now();
            processor.onaudioprocess = (event) => {
              if (instance.state !== "recording" || stopped) return;
              liveSamples.push(
                new Float32Array(event.inputBuffer.getChannelData(0)),
              );
              const now = Date.now();
              if (now - lastPreviewFinished < 1200 || liveBusy.current) return;
              const endOffset = liveSamples.length;
              if (endOffset <= committedOffset) return;
              const snapshot = liveSamples.slice(committedOffset, endOffset);
              const pauseReady =
                (lastSpeech > 0 &&
                  now - lastSpeech >= 850 &&
                  endOffset - committedOffset >= 4) ||
                endOffset - committedOffset >= 40;
              liveBusy.current = true;
              liveTask = samplesToPcmWav(snapshot, captureSampleRate)
                .then((file) =>
                  mounted.current && !stopped ? onLiveFile(file) : undefined,
                )
                .then((partial) => {
                  if (!mounted.current || stopped) return;
                  if (typeof partial === "string") {
                    const trimmed = partial.trim();
                    const combined = [committedText, trimmed]
                      .filter(Boolean)
                      .join(" ");
                    onLiveTranscript?.(combined);
                    if (pauseReady && trimmed) {
                      committedText = combined;
                      committedOffset = endOffset;
                    }
                  }
                })
                .catch(() => {
                  if (mounted.current && !stopped) onLiveError?.();
                })
                .finally(() => {
                  lastPreviewFinished = Date.now();
                  liveBusy.current = false;
                });
            };
          }
          const samples = new Float32Array(analyser.fftSize);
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
            onElapsedChange?.(Math.floor((now - started) / 1000));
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
