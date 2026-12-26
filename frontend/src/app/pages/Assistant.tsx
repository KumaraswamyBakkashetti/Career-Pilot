import { useState } from "react";
import { askAssistant } from "../../api/coaching";
import { ApiError } from "../../api/client";
import { errorMessage } from "../errorMessage";
import { Button } from "../ui/Button";
import { Card } from "./parts";

const SUGGESTIONS = [
  "What should I practise next?",
  "How do I prepare for my next interview?",
  "Give me a study plan for this week",
];

const problem = (failure: unknown) =>
  failure instanceof ApiError && failure.code.startsWith("INTERVIEW_")
    ? "The assistant is not available right now. Check that the local language model is running, then try again."
    : errorMessage(failure);

export function Assistant({ token }: { token: string }) {
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState("");
  const [reply, setReply] = useState<{ answer: string; model: string }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const ask = async (text: string) => {
    setBusy(true);
    setAsked(text);
    setQuestion("");
    setReply(undefined);
    setError("");
    try {
      setReply(await askAssistant(token, text));
    } catch (failure) {
      setQuestion(text);
      setError(problem(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Career assistant" className="pg-assistant">
      <p className="pg-note">
        Answers come from a small AI model running in Ollama, so no outside
        company sees them. It knows your target role, practice plan and learning
        resources, and it can be wrong.
      </p>
      <div className="pg-reply" role="status">
        {asked && <p className="pg-asked">{asked}</p>}
        {busy && <p>Thinking…</p>}
        {reply && (
          <>
            <p>{reply.answer}</p>
            <small>Answered by {reply.model}</small>
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {!asked && (
        <ul className="pg-suggestions">
          {SUGGESTIONS.map((text) => (
            <li key={text}>
              <button type="button" onClick={() => void ask(text)}>
                {text}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void ask(question.trim());
        }}
      >
        <input
          aria-label="Ask the career assistant"
          placeholder="Ask a career question…"
          maxLength={400}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
        />
        <Button type="submit" disabled={busy || question.trim().length < 3}>
          Ask
        </Button>
      </form>
    </Card>
  );
}
