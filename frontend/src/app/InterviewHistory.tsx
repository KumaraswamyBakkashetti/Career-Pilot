import { useEffect, useState } from "react";
import {
  correctInterviewTranscript,
  deleteInterviewSession,
  listInterviewSessions,
  type InterviewSession,
} from "../api/interview";
import { InterviewReflection } from "./InterviewReflection";
import { INTERVIEW_TYPES, STAGE_LABELS } from "./interviewRounds";
import { StudioHeader } from "./studio/StudioHeader";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import { TrashIcon } from "./ui/Icons";
import "./interview-studio.css";
import "./interview-history.css";

export function InterviewHistory({
  token,
  onClose,
  onPractice,
}: {
  token: string;
  onClose: () => void;
  onPractice: (skillId?: string) => void;
}) {
  const [sessions, setSessions] = useState<InterviewSession[]>([]);
  const [selected, setSelected] = useState<InterviewSession | null>(null);
  const [toDelete, setToDelete] = useState<InterviewSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Scores can arrive while results are open, so the list is fetched again on return.
  const [reloads, setReloads] = useState(0);
  useEffect(() => {
    let active = true;
    listInterviewSessions(token)
      .then(
        (values) => {
          if (active) setSessions(values);
        },
        () => {
          if (active)
            setError(
              "Could not load your interview history. Check the backend and try again.",
            );
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, reloads]);
  async function remove(session: InterviewSession) {
    try {
      await deleteInterviewSession(token, session.session_id);
      setSessions((values) =>
        values.filter((item) => item.session_id !== session.session_id),
      );
    } catch {
      setError("Could not delete this interview. Please try again.");
    }
  }
  if (selected)
    return (
      <InterviewReflection
        token={token}
        sessionId={selected.session_id}
        savedFeedback={selected.feedback?.result ?? null}
        roleName={selected.role_name}
        backLabel="Back to history"
        initialTurns={selected.turns.map((turn) => ({
          ...turn,
          label: STAGE_LABELS[turn.stage],
        }))}
        onBack={() => {
          setSelected(null);
          setReloads((value) => value + 1);
        }}
        onClose={onClose}
        onPractise={onPractice}
        onSave={async (turns) => {
          const updated = await correctInterviewTranscript(
            token,
            selected.session_id,
            turns.map((turn) => turn.answer),
          );
          setSessions((values) =>
            values.map((item) =>
              item.session_id === updated.session_id ? updated : item,
            ),
          );
        }}
      />
    );
  const scored = sessions
    .map(overallScore)
    .filter((score): score is number => score !== null);
  return (
    <section
      className="voice-studio structured-interview"
      aria-labelledby="history-title"
    >
      <div className="iv-page">
        <StudioHeader
          title="Interview history"
          closeLabel="Close interview history"
          onClose={onClose}
        />
        <div className="iv-setup ih-page">
          <h1 id="history-title">Your interviews</h1>
          {scored.length > 0 && (
            <p className="ih-summary">
              Latest score <b>{scored[0]!.toFixed(1)}</b> · Best{" "}
              <b>{Math.max(...scored).toFixed(1)}</b> · {scored.length} scored
            </p>
          )}
          {loading && <p role="status">Loading your interviews…</p>}
          {error && <p role="alert">{error}</p>}
          {!loading && !error && sessions.length === 0 && (
            <div className="iv-card ih-empty">
              <h2>No interviews yet</h2>
              <p>
                Answer one question in a structured interview and it will be
                saved here, even if you stop early.
              </p>
              <button
                type="button"
                className="iv-primary"
                onClick={() => onPractice()}
              >
                Start an interview
              </button>
            </div>
          )}
          <ul className="ih-list">
            {sessions.map((session) => (
              <HistoryItem
                key={session.session_id}
                session={session}
                onOpen={() => setSelected(session)}
                onContinue={() => onPractice()}
                onDelete={() => setToDelete(session)}
              />
            ))}
          </ul>
        </div>
      </div>
      {toDelete && (
        <ConfirmDialog
          title="Delete this interview?"
          description="The transcript will be removed from your history. This cannot be undone."
          confirmLabel="Delete interview"
          onCancel={() => setToDelete(null)}
          onConfirm={() => {
            const session = toDelete;
            setToDelete(null);
            void remove(session);
          }}
        />
      )}
    </section>
  );
}

const overallScore = (session: InterviewSession) =>
  session.feedback?.result?.readiness?.overall_score ?? null;

const STATUS: Record<InterviewSession["status"], string> = {
  completed: "Completed",
  ended_early: "Ended early",
  in_progress: "Not finished",
};

function HistoryItem({
  session,
  onOpen,
  onContinue,
  onDelete,
}: {
  session: InterviewSession;
  onOpen: () => void;
  onContinue: () => void;
  onDelete: () => void;
}) {
  const score = overallScore(session);
  const unfinished = session.status === "in_progress";
  const when = new Date(session.updated_at).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const subject = `${session.role_name}, ${when}`;
  const count = session.turns.length;
  return (
    <li className="iv-card">
      <p
        className="ih-score"
        aria-label={
          score === null
            ? "Not scored"
            : `Overall score ${score.toFixed(1)} out of 10`
        }
      >
        <strong>{score?.toFixed(1) ?? "–"}</strong>
        <span>{score === null ? "Not scored" : "/ 10"}</span>
      </p>
      <div className="ih-about">
        <h2>{session.role_name}</h2>
        <p>
          {INTERVIEW_TYPES[session.interview_type ?? "full"].title} · {when}
        </p>
        <p>
          <span className={`ih-status ih-${session.status}`}>
            {STATUS[session.status]}
          </span>{" "}
          {count} {count === 1 ? "answer" : "answers"}
        </p>
      </div>
      <div className="ih-actions">
        {unfinished && (
          <button
            type="button"
            className="iv-primary"
            aria-label={`Continue: ${subject}`}
            onClick={onContinue}
          >
            Continue
          </button>
        )}
        {count > 0 && (
          <button
            type="button"
            className="iv-secondary"
            aria-label={`View results: ${subject}`}
            onClick={onOpen}
          >
            View results
          </button>
        )}
        <button
          type="button"
          className="iv-icon-button"
          aria-label={`Delete: ${subject}`}
          onClick={onDelete}
        >
          <TrashIcon size={18} />
        </button>
      </div>
    </li>
  );
}
