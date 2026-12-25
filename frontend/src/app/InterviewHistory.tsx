import { useEffect, useState } from "react";
import {
  correctInterviewTranscript,
  deleteInterviewSession,
  listInterviewSessions,
  type InterviewSession,
} from "../api/interview";
import { InterviewReflection } from "./InterviewReflection";
import { STAGE_LABELS } from "./interviewRounds";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import "./interview-history.css";

export function InterviewHistory({
  token,
  onClose,
}: {
  token: string;
  onClose: () => void;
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
  return (
    <main className="history-screen">
      <div className="history-wrap">
        <button type="button" onClick={onClose}>
          ← Back to dashboard
        </button>
        <p className="history-kicker">YOUR PRACTICE SPACE</p>
        <h1>
          Interview history<span>.</span>
        </h1>
        <p>
          Revisit your conversations, including interviews you ended early.
          Review and correct transcripts before requesting practice feedback.
        </p>
        {loading && <p role="status">Loading your interviews…</p>}
        {error && <p role="alert">{error}</p>}
        {!loading && !error && sessions.length === 0 && (
          <p>
            No saved interviews yet. Complete an answer in your next interview
            to see it here.
          </p>
        )}
        <div className="history-list">
          {sessions.map((session) => (
            <article key={session.session_id}>
              <div>
                <span>{new Date(session.updated_at).toLocaleString()}</span>
                <h2>{session.role_name}</h2>
                <p>
                  {session.status === "completed"
                    ? "Completed"
                    : session.status === "ended_early"
                      ? "Ended early"
                      : "In progress or interrupted"}{" "}
                  · {session.turns.length}{" "}
                  {session.turns.length === 1 ? "answer" : "answers"}
                </p>
              </div>
              <div>
                <button type="button" onClick={() => setSelected(session)}>
                  View results
                </button>
                <button
                  type="button"
                  className="history-delete"
                  onClick={() => setToDelete(session)}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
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
    </main>
  );
}
