import type { PractisedInterview } from "../../api/coaching";
import { INTERVIEW_TYPES, TYPE_KEYS } from "../interviewRounds";
import { Button } from "../ui/Button";
import type { PageProps } from "./PageProps";
import { Card, InterviewTypes, PageHead, WhenLoaded } from "./parts";

export function InterviewsPage({ coaching, onOpen, onPractise }: PageProps) {
  return (
    <>
      <PageHead
        title="Mock interviews"
        intro="Answer by voice or by typing. An unfinished interview can be continued from the next screen."
      />
      <Card title="Choose an interview">
        <InterviewTypes types={TYPE_KEYS} onPractise={onPractise} />
      </Card>
      <Card
        title="Your latest interviews"
        action={
          <Button variant="quiet" onClick={() => onOpen("history")}>
            All interviews and answers
          </Button>
        }
      >
        <WhenLoaded
          data={coaching.progress}
          what="interviews"
          onRetry={coaching.reload}
        >
          {({ interviews }) => (
            <InterviewList interviews={interviews.slice(0, 5)} />
          )}
        </WhenLoaded>
      </Card>
    </>
  );
}

export function InterviewList({
  interviews,
}: {
  interviews: PractisedInterview[];
}) {
  if (interviews.length === 0)
    return <p className="pg-note">You have not practised an interview yet.</p>;
  return (
    <ul className="pg-rows">
      {interviews.map((item) => (
        <li key={item.session_id}>
          <div>
            <strong>{INTERVIEW_TYPES[item.interview_type].title}</strong>
            <p>
              {item.role_name} ·{" "}
              {new Date(item.held_at).toLocaleDateString(undefined, {
                dateStyle: "medium",
              })}{" "}
              · {item.answers} {item.answers === 1 ? "answer" : "answers"}
            </p>
          </div>
          <b>{item.percent === null ? "Not scored" : `${item.percent}%`}</b>
        </li>
      ))}
    </ul>
  );
}
