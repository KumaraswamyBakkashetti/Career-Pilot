import { useEffect, useRef, useState } from "react";
import { SpeechDetector, loudness } from "./liveTranscript";

type State = "idle" | "requesting" | "listening" | "heard" | "blocked";
const TICKS_TO_CONFIRM = 5;

/** Lets someone confirm they can be heard before the first question is asked. */
export function MicrophoneCheck() {
  const [state, setState] = useState<State>("idle");
  const [level, setLevel] = useState(0);
  const release = useRef<(() => void) | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      release.current?.();
    };
  }, []);

  async function check() {
    release.current?.();
    setState("requesting");
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      const audio = new AudioContext();
      const analyser = audio.createAnalyser();
      analyser.fftSize = 1024;
      audio.createMediaStreamSource(media).connect(analyser);
      const wave = new Float32Array(analyser.fftSize);
      const detector = new SpeechDetector();
      let ticks = 0;
      const timer = setInterval(() => {
        analyser.getFloatTimeDomainData(wave);
        const value = loudness(wave);
        setLevel(Math.min(1, value * 12));
        if (detector.hears(value) && ++ticks >= TICKS_TO_CONFIRM) {
          release.current?.();
          setState("heard");
        }
      }, 100);
      release.current = () => {
        clearInterval(timer);
        media.getTracks().forEach((track) => track.stop());
        void audio.close();
        release.current = null;
      };
      if (!mounted.current) release.current();
      else setState("listening");
    } catch {
      if (mounted.current) setState("blocked");
    }
  }

  const text = {
    idle: "Check that we can hear you",
    requesting: "Allow access in your browser",
    listening: "Say a few words…",
    heard: "We can hear you clearly",
    blocked: "Not available. Allow access or connect a microphone",
  }[state];
  return (
    <li
      className={
        state === "heard" ? "ready" : state === "blocked" ? "problem" : ""
      }
    >
      <span className="iv-check-dot" aria-hidden="true" />
      <div>
        <strong>Microphone</strong>
        <small role="status">{text}</small>
      </div>
      {state === "listening" ? (
        <span className="iv-meter" aria-hidden="true">
          <i style={{ transform: `scaleX(${level})` }} />
        </span>
      ) : (
        <button
          type="button"
          className="iv-quiet"
          disabled={state === "requesting"}
          onClick={() => void check()}
        >
          {state === "idle" || state === "requesting" ? "Test" : "Test again"}
        </button>
      )}
    </li>
  );
}
