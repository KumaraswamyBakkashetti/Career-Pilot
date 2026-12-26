import { useState, type CSSProperties } from "react";
import { InterviewRecorder, MAX_ANSWER_SECONDS } from "./InterviewRecorder";
import { INTERVIEW_TYPES, STAGE_LABELS } from "./interviewRounds";
import { formatDuration } from "./interviewWording";
import { Conversation } from "./studio/Conversation";
import { Interviewer } from "./studio/Interviewer";
import { LiveTranscript } from "./studio/LiveTranscript";
import { StudioHeader } from "./studio/StudioHeader";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import {
  MAX_ANSWER_LENGTH,
  type LiveInterviewState,
} from "./useStructuredInterview";

const LOW_TIME_SECONDS = 20;
const VOICE_PHASES = {
  idle: "Ready when you are",
  speaking: "Asking your question",
  requesting: "Waiting for microphone permission",
  recording: "Listening",
  processing: "Preparing your recording",
};

export function LiveInterview({
  interview,
  onClose,
}: {
  interview: LiveInterviewState;
  onClose: () => void;
}) {
  const [asking, setAsking] = useState<"end" | "leave" | null>(null);
  const { busy, current, draft, ending, error, turns, voiceStatus } = interview;
  const phase = ending
    ? "Saving your interview"
    : busy
      ? interview.busyText
      : draft
        ? "Your turn to write"
        : error
          ? "Paused"
          : VOICE_PHASES[voiceStatus];
  const mood = busy ? "thinking" : draft ? "idle" : voiceStatus;

  return (
    <section
      className="voice-studio structured-interview"
      aria-labelledby="structured-title"
    >
      <div className="iv-page iv-live">
        <StudioHeader
          title={interview.roleName || "Interview"}
          detail={`Question ${turns.length + 1}`}
          closeLabel="Close interview studio"
          onClose={() => setAsking("leave")}
        >
          <button
            type="button"
            className="iv-secondary iv-end"
            disabled={ending || !current}
            onClick={() => setAsking("end")}
          >
            {ending ? "Saving…" : "End interview"}
          </button>
        </StudioHeader>
        <Progress current={current} type={interview.type} />
        <div className="iv-body">
          <div
            className={`iv-stage voice-${mood}`}
            style={{ "--voice-level": interview.voiceLevel } as CSSProperties}
          >
            <Interviewer
              phase={phase}
              listening={voiceStatus === "recording"}
            />
            <h1
              key={current?.question ?? "preparing"}
              id="structured-title"
              className="iv-question"
            >
              {current?.spoken ?? "Preparing your interview…"}
            </h1>
            {draft ? (
              <WrittenAnswer interview={interview} draft={draft} />
            ) : (
              <SpokenAnswer interview={interview} />
            )}
            {error && <p role="alert">{error}</p>}
            {!draft && <SpokenActions interview={interview} />}
          </div>
          <Conversation
            exchanges={turns.map((turn) => ({
              ...turn,
              label: STAGE_LABELS[turn.stage],
            }))}
          >
            Answers are saved as you go. You can correct the wording at the end,
            before you ask for feedback.
          </Conversation>
        </div>
      </div>
      {asking === "end" && (
        <ConfirmDialog
          title="End this interview?"
          description="Your answers so far will be saved and you will go to your results. You cannot continue this interview afterwards."
          confirmLabel="End and view results"
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null);
            interview.end();
          }}
        />
      )}
      {asking === "leave" && (
        <ConfirmDialog
          title="Leave for now?"
          description="Finished answers are saved and you can continue later. The answer you are giving now will be lost."
          confirmLabel="Leave interview"
          onCancel={() => setAsking(null)}
          onConfirm={onClose}
        />
      )}
    </section>
  );
}

function Progress({
  current,
  type,
}: Pick<LiveInterviewState, "current" | "type">) {
  const { rounds } = INTERVIEW_TYPES[type];
  return (
    <ol className="iv-progress" aria-label="Interview progress">
      {rounds.slice(0, current?.total_rounds).map((round, index) => {
        const active = index + 1 === current?.round_index;
        const complete = index + 1 < (current?.round_index ?? 0);
        return (
          <li
            key={round.key}
            className={complete ? "complete" : active ? "current" : ""}
            aria-current={active ? "step" : undefined}
          >
            <strong>{round.title}</strong>
            <small>
              {complete
                ? "Done"
                : active && current?.stage.endsWith("_followup")
                  ? "Follow-up"
                  : (active && current?.focus) || round.detail}
            </small>
          </li>
        );
      })}
    </ol>
  );
}

function WrittenAnswer({
  interview,
  draft,
}: {
  interview: LiveInterviewState;
  draft: NonNullable<LiveInterviewState["draft"]>;
}) {
  const { busy } = interview;
  return (
    <form
      className="iv-answer iv-draft"
      onSubmit={(event) => {
        event.preventDefault();
        interview.submitDraft();
      }}
    >
      <label htmlFor="answer-draft">{draft.title}</label>
      <textarea
        id="answer-draft"
        autoFocus
        value={draft.text}
        maxLength={MAX_ANSWER_LENGTH}
        disabled={busy}
        onChange={(event) => interview.editDraft(event.target.value)}
      />
      <div className="iv-actions">
        <button
          type="submit"
          className="iv-primary"
          disabled={busy || !draft.text.trim()}
        >
          Send answer
        </button>
        {interview.canRecord && (
          <button
            type="button"
            className="iv-secondary"
            disabled={busy}
            onClick={interview.listenAgain}
          >
            Record instead
          </button>
        )}
      </div>
    </form>
  );
}

const spokenWords = ({ words }: LiveInterviewState) =>
  [words.settled, words.changing].filter(Boolean).join(" ");

function SpokenAnswer({ interview }: { interview: LiveInterviewState }) {
  const { elapsedSeconds, pending } = interview;
  const listening = interview.voiceStatus === "recording";
  const text = spokenWords(interview);
  const wordCount = text ? text.split(/\s+/).length : 0;
  const secondsLeft = Math.max(0, MAX_ANSWER_SECONDS - elapsedSeconds);
  const lowTime = secondsLeft <= LOW_TIME_SECONDS;
  return (
    <LiveTranscript
      title={pending ? "Your answer" : "Live transcript"}
      meter={
        listening && (
          <span className={lowTime ? "iv-low-time" : ""}>
            {wordCount > 0 && `${wordCount} words · `}
            {lowTime
              ? `${secondsLeft}s left`
              : `${formatDuration(elapsedSeconds)} / ${formatDuration(MAX_ANSWER_SECONDS)}`}
          </span>
        )
      }
      finished={pending?.answer}
      live={interview.words}
      listening={listening}
      waiting={interview.busy}
      unavailable={interview.wordsUnavailable}
      hint={interview.hint}
      notHeard="We can't hear you yet. Check that the right microphone is on, or type your answer."
    />
  );
}

function SpokenActions({ interview }: { interview: LiveInterviewState }) {
  const { busy, current, ending, error, pending, unsentAudio } = interview;
  const { key, ...recorder } = interview.recorder;
  return (
    <div className="iv-actions">
      {pending ? (
        error && (
          <button
            type="button"
            className="iv-primary"
            disabled={busy}
            onClick={interview.retrySubmit}
          >
            Retry next question
          </button>
        )
      ) : unsentAudio ? (
        <button
          type="button"
          className="iv-primary"
          disabled={busy}
          onClick={interview.retryTranscription}
        >
          Try transcribing again
        </button>
      ) : (
        current && (
          <InterviewRecorder
            key={key}
            {...recorder}
            autoStart
            autoFinish={interview.preferences.autoFinish}
            readAloud={interview.preferences.readAloud}
            startDelay={interview.turns.length === 0 ? 450 : 0}
            questionText={current.spoken}
            disabled={busy}
            onRecording={() => {}}
          />
        )
      )}
      {current && !pending && !busy && !ending && (
        <>
          <button
            type="button"
            className="iv-secondary"
            onClick={interview.listenAgain}
          >
            {unsentAudio ? "Record again" : "Restart question"}
          </button>
          <button
            type="button"
            className="iv-secondary"
            onClick={() => interview.writeAnswer(spokenWords(interview))}
          >
            Type instead
          </button>
        </>
      )}
    </div>
  );
}
