import { useEffect, useRef, type ReactNode } from "react";
import type { ListeningHint } from "../InterviewRecorder";
import type { LiveWords } from "./liveWords";

export function LiveTranscript({
  title,
  meter,
  finished,
  live,
  listening,
  waiting = false,
  unavailable,
  hint,
  notHeard,
}: {
  title: string;
  meter?: ReactNode;
  /** The final wording, once there is one. It replaces the live words. */
  finished?: string;
  live: LiveWords;
  listening: boolean;
  waiting?: boolean;
  unavailable: boolean;
  hint: ListeningHint;
  notHeard: string;
}) {
  const words = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (words.current) words.current.scrollTop = words.current.scrollHeight;
  }, [live]);

  return (
    <div
      className={`iv-answer${listening ? " active" : ""}`}
      data-testid="live-transcript"
    >
      <div className="iv-answer-head">
        <span>{title}</span>
        {meter}
      </div>
      <div className="iv-words" ref={words}>
        {finished ? (
          <p>{finished}</p>
        ) : live.settled || live.changing ? (
          <p>
            {live.settled} <span className="iv-changing">{live.changing}</span>
          </p>
        ) : (
          <p className="iv-placeholder">
            {!listening
              ? waiting
                ? "One moment…"
                : "Your words will appear here as you speak."
              : unavailable
                ? "Live text is unavailable right now. Keep going, your full answer is being recorded."
                : "Start speaking when you're ready."}
          </p>
        )}
      </div>
      <div className="iv-hint" role="status">
        {hint?.kind === "finishing" &&
          `Finishing in ${hint.seconds}s. Keep talking to continue.`}
        {hint?.kind === "not-heard" && notHeard}
      </div>
    </div>
  );
}
