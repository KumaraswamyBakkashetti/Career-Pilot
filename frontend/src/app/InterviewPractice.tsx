import type { CSSProperties } from "react";
import { InterviewRecorder } from "./InterviewRecorder";
import { InterviewReflection } from "./InterviewReflection";
import { ReferenceFeedback } from "./ReferenceFeedback";
import { Conversation } from "./studio/Conversation";
import { Interviewer } from "./studio/Interviewer";
import { LiveTranscript } from "./studio/LiveTranscript";
import { StudioHeader } from "./studio/StudioHeader";
import {
  useQuestionPractice,
  type QuestionPractice,
} from "./useQuestionPractice";
import "./interview-studio.css";
import "./interview-setup.css";
import "./interview-live.css";
import "./interview-results.css";

const MAX_FOLLOW_UP_LENGTH = 4000;

export function InterviewPractice({
  token,
  onClose,
}: {
  token: string;
  onClose?: () => void;
}) {
  const practice = useQuestionPractice(token);
  const { currentQuestion, locked, reviewing, turns } = practice;
  const { key, ...recorder } = practice.recorder;

  if (practice.results)
    return (
      <InterviewReflection
        token={token}
        practice={{
          questionId: practice.question,
          openingQuestion: practice.opening ?? "",
        }}
        backLabel="Back to practice"
        initialTurns={practice.results}
        onClose={onClose}
        onBack={practice.leaveResults}
      />
    );

  return (
    <section
      className="voice-studio structured-interview"
      aria-labelledby="interview-title"
    >
      <div className="iv-page iv-live">
        <StudioHeader
          title="Question practice"
          detail={`${turns.length} of 5 ${turns.length === 1 ? "answer" : "answers"}`}
          closeLabel="Close interview studio"
          onClose={onClose}
        >
          {(practice.conversation ||
            turns.length > 0 ||
            practice.hasTranscript) && (
            <button
              type="button"
              className="iv-secondary iv-end"
              disabled={
                !practice.conversation && (practice.busy || practice.recording)
              }
              onClick={practice.showResults}
            >
              {practice.conversation ? "End conversation" : "View results"}
            </button>
          )}
        </StudioHeader>
        <div className="iv-body">
          <div
            className={`iv-stage voice-${practice.mood}`}
            style={{ "--voice-level": practice.voiceLevel } as CSSProperties}
          >
            <QuestionChoice practice={practice} />
            <Interviewer
              phase={practice.phase}
              listening={practice.listening}
            />
            <h1
              key={currentQuestion}
              id="interview-title"
              className="iv-question"
            >
              {currentQuestion ?? "Choose a question to begin."}
            </h1>
            {reviewing ? (
              <ReviewAnswer practice={practice} />
            ) : (
              <LiveTranscript
                title="Live transcript"
                finished={practice.transcript}
                live={practice.words}
                listening={practice.listening}
                unavailable={practice.wordsUnavailable}
                hint={practice.hint}
                notHeard="We can't hear you yet. Check that the right microphone is on."
              />
            )}
            {practice.error && <p role="alert">{practice.error}</p>}
            <div className={`iv-actions${reviewing ? " iv-again" : ""}`}>
              <InterviewRecorder
                key={key}
                {...recorder}
                startLabel={
                  reviewing ? "Record again" : "Start voice interview"
                }
                disabled={practice.busy || !practice.question}
                questionText={currentQuestion}
              />
              {practice.followUp && !locked && (
                <button
                  type="button"
                  className="iv-secondary"
                  onClick={practice.reset}
                >
                  Start over
                </button>
              )}
            </div>
            {practice.feedback && (
              <div className="iv-card">
                <ReferenceFeedback feedback={practice.feedback} />
              </div>
            )}
            <UploadedAnswer practice={practice} />
          </div>
          <Conversation
            exchanges={turns.map((turn, index) => ({
              ...turn,
              label: index === 0 ? "Opening question" : "Follow-up",
            }))}
          >
            Automatic follow-ups use your answer before you correct it. Practice
            is not saved to your history.
            {practice.conversation &&
              " Ending now discards an answer still being recorded."}
          </Conversation>
        </div>
      </div>
    </section>
  );
}

function QuestionChoice({ practice }: { practice: QuestionPractice }) {
  return (
    <div className="iv-choice">
      <label>
        Question
        <select
          value={practice.question}
          disabled={practice.locked || !practice.questions.length}
          onChange={(event) => practice.chooseQuestion(event.target.value)}
        >
          {practice.questions.map((item) => (
            <option key={item.id} value={item.id}>
              {item.domain}: {item.question}
            </option>
          ))}
        </select>
      </label>
      <label className="iv-toggle">
        <input
          type="checkbox"
          checked={practice.continuous}
          disabled={practice.locked}
          onChange={(event) => practice.setContinuous(event.target.checked)}
        />
        Continue with follow-up questions
      </label>
    </div>
  );
}

function ReviewAnswer({ practice }: { practice: QuestionPractice }) {
  const { followUp, noMoreFollowUps, reviewed, transcript } = practice;
  const tooLong = transcript.length > MAX_FOLLOW_UP_LENGTH;
  const ready = reviewed && !!transcript.trim();
  return (
    <div className="iv-answer iv-draft">
      <label htmlFor="practice-answer">Review and correct the transcript</label>
      <textarea
        id="practice-answer"
        value={transcript}
        maxLength={20000}
        onChange={(event) => practice.editTranscript(event.target.value)}
      />
      <label className="iv-toggle">
        <input
          type="checkbox"
          checked={reviewed}
          onChange={(event) => practice.setReviewed(event.target.checked)}
        />
        I reviewed and corrected the transcript.
      </label>
      <div className="iv-actions">
        <button
          type="button"
          className="iv-primary"
          disabled={!ready || tooLong || noMoreFollowUps}
          onClick={practice.nextFollowUp}
        >
          Ask a follow-up question
        </button>
        {!followUp && (
          <button
            type="button"
            className="iv-secondary"
            disabled={!ready}
            onClick={practice.evaluate}
          >
            Compare with reference
          </button>
        )}
      </div>
      {(followUp || noMoreFollowUps || tooLong) && (
        <p className="iv-note">
          {tooLong
            ? "Shorten the answer to 4,000 characters to ask for a follow-up."
            : noMoreFollowUps
              ? "No more follow-ups are available for this question."
              : "Follow-up answers are not compared with the original reference."}
        </p>
      )}
    </div>
  );
}

function UploadedAnswer({ practice }: { practice: QuestionPractice }) {
  const { busy, file, locked } = practice;
  return (
    <details className="iv-card iv-details">
      <summary>Use a recording instead</summary>
      <label className="iv-field">
        Answer recording (PCM WAV, up to 120 seconds and 20 MiB)
        <input
          key={practice.uploadKey}
          type="file"
          accept=".wav,audio/wav,audio/x-wav"
          disabled={locked}
          onChange={(event) =>
            practice.chooseFile(event.target.files?.[0] ?? null)
          }
        />
      </label>
      <button
        type="button"
        className="iv-secondary"
        disabled={locked || !file || !practice.question}
        onClick={practice.transcribeFile}
      >
        {busy ? "Processing…" : "Transcribe answer"}
      </button>
    </details>
  );
}
