import { useState, type ReactNode } from "react";
import { ApiError } from "../../api/client";
import type { Answer } from "../../api/company";
import { errorMessage } from "../errorMessage";
import { Button } from "../ui/Button";

const MESSAGES: Record<string, string> = {
  ANSWERS_NOT_CONFIGURED: "New answers are not set up on this server.",
  ANSWERS_LIMIT:
    "The free answers for today are used up. Answers that were opened before still work, and new ones are possible tomorrow.",
  ANSWERS_FAILED: "The answer could not be written. Try again in a minute.",
  RATE_LIMITED:
    "You have opened many new answers today. Try again tomorrow. Answers that were opened before still work.",
};

function Full({ answer }: { answer: Answer }) {
  return (
    <div className="cg-answer">
      <h3>{answer.personal ? "Build your own answer" : "Answer"}</h3>
      {answer.personal && (
        <p>
          This is about your own experience, so nobody can answer it for you.
        </p>
      )}
      {answer.answer && <p>{answer.answer}</p>}
      <ol>
        {answer.points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ol>
      {answer.code && (
        <pre>
          <code>{answer.code}</code>
        </pre>
      )}
      {answer.complexity && (
        <p>
          <strong>Complexity:</strong> {answer.complexity}
        </p>
      )}
      {answer.avoid && (
        <p>
          <strong>Avoid:</strong> {answer.avoid}
        </p>
      )}
      <p>
        <strong>They may ask next:</strong> {answer.follow_up}
      </p>
    </div>
  );
}

/** A hint or an answer, shown only when the student asks for it. */
export function QuestionHelp({
  personal,
  load,
  children,
}: {
  personal: boolean;
  load: () => Promise<Answer>;
  children: ReactNode;
}) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [hint, setHint] = useState(false);
  const [full, setFull] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const show = async (which: "hint" | "full") => {
    if (which === "hint") setHint(!hint);
    else setFull(!full);
    if (answer || waiting) return;
    setWaiting(true);
    setError("");
    try {
      setAnswer(await load());
    } catch (problem) {
      setHint(false);
      setFull(false);
      setError(
        (problem instanceof ApiError && MESSAGES[problem.code]) ||
          errorMessage(problem),
      );
    }
    setWaiting(false);
  };
  return (
    <>
      <div className="cg-actions">
        <Button
          variant="secondary"
          aria-expanded={hint}
          onClick={() => void show("hint")}
        >
          {hint ? "Hide the hint" : "Show a hint"}
        </Button>
        <Button
          variant="secondary"
          aria-expanded={full}
          onClick={() => void show("full")}
        >
          {full ? "Hide" : "Show"} {personal ? "how to answer" : "answer"}
        </Button>
        {children}
      </div>
      <div className="cg-help" aria-live="polite">
        {waiting && <p>Writing it now. This takes a few seconds.</p>}
        {error && <p className="pg-alert">{error}</p>}
        {answer && hint && (
          <p className="cg-hint">
            <strong>{answer.personal ? "What they look for:" : "Hint:"}</strong>{" "}
            {answer.hint}
          </p>
        )}
        {answer && full && <Full answer={answer} />}
        {answer && (hint || full) && (
          <small>
            Written by AI ({answer.model.replace(/^.*\//, "")}). It can be
            wrong, so check what matters.
          </small>
        )}
      </div>
    </>
  );
}
