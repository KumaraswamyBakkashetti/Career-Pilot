import { useState } from "react";
import type {
  CompanyGuide as Guide,
  Mentioned,
  QuestionKind,
  ReportedQuestion,
  Source,
} from "../../api/company";
import { MAX_CUSTOM_QUESTIONS } from "../interviewRounds";
import { Button } from "../ui/Button";
import type { PageProps } from "./PageProps";
import { Card } from "./parts";

const KINDS: [QuestionKind, string][] = [
  ["dsa", "Coding and DSA"],
  ["ai", "AI and machine learning"],
  ["system_design", "System design"],
  ["technical", "Technical knowledge"],
  ["behavioral", "Behavioural"],
  ["other", "Other questions"],
];
const FEW_PAGES = 3;
const FEW_QUESTIONS = 5;

const siteOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");
const pagesText = (count: number) =>
  `${count} ${count === 1 ? "page" : "pages"}`;

function Topics({
  title,
  items,
  total,
  none,
}: {
  title: string;
  items: Mentioned[];
  total: number;
  none: string;
}) {
  return (
    <Card title={title}>
      {items.length ? (
        <ul className="pg-counts">
          {items.map(({ name, pages }) => (
            <li key={name}>
              <span>{name}</span>
              <small>
                {pages} of {pagesText(total)}
              </small>
            </li>
          ))}
        </ul>
      ) : (
        <p>{none}</p>
      )}
    </Card>
  );
}

function Links({ items }: { items: Source[] }) {
  return (
    <ul className="pg-links">
      {items.map(({ title, url }) => (
        <li key={url}>
          <a href={url} target="_blank" rel="noreferrer">
            {title}
          </a>{" "}
          <small>{siteOf(url)}</small>
        </li>
      ))}
    </ul>
  );
}

function Question({
  question: { text, url, published },
  chosen,
  full,
  onChoose,
}: {
  question: ReportedQuestion;
  chosen: boolean;
  full: boolean;
  onChoose: () => void;
}) {
  return (
    <li>
      <label>
        <input
          type="checkbox"
          checked={chosen}
          disabled={full && !chosen}
          onChange={onChoose}
        />
        <span>{text}</span>
      </label>
      <small>
        Reported on{" "}
        <a href={url} target="_blank" rel="noreferrer">
          {siteOf(url)}
        </a>
        {published &&
          `, ${new Date(published).toLocaleDateString(undefined, { month: "short", year: "numeric", timeZone: "UTC" })}`}
      </small>
    </li>
  );
}

export function CompanyGuide({
  guide: { company, role_name, findings },
  onPractise,
}: {
  guide: Guide;
  onPractise: PageProps["onPractise"];
}) {
  const [chosen, setChosen] = useState<string[]>([]);
  if (!findings) return null;
  const { rounds, dsa, ai, questions, sources, more } = findings;
  const choose = (text: string) =>
    setChosen((now) =>
      now.includes(text) ? now.filter((item) => item !== text) : [...now, text],
    );
  const groups = KINDS.map(([kind, label]) => ({
    label,
    items: questions.filter((question) => question.kind === kind),
  })).filter(({ items }) => items.length);
  return (
    <>
      <Card title={`${company} interviews`}>
        <p>
          Found on {pagesText(sources.length)} for {role_name}. Many of these
          pages are written by interview preparation sites, not by candidates.
          Nothing here comes from {company}, and your interview can be
          different.
        </p>
        {(sources.length < FEW_PAGES || questions.length < FEW_QUESTIONS) && (
          <p className="pg-alert">
            {sources.length
              ? `Very little is written about interviews at ${company}, so treat this as a hint only.`
              : `No public page about interviews at ${company} was found. Check the spelling, or practise your own questions.`}
          </p>
        )}
        {rounds.length > 0 && (
          <>
            <h3>Interview rounds mentioned</h3>
            <ul className="pg-counts">
              {rounds.map(({ name, pages }) => (
                <li key={name}>
                  <span>{name}</span>
                  <small>
                    {pages} of {pagesText(sources.length)}
                  </small>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
      {sources.length > 0 && (
        <div className="pg-grid pg-three">
          <Topics
            title="DSA topics"
            items={dsa}
            total={sources.length}
            none="The pages mention no DSA topics."
          />
          <Topics
            title="AI and ML topics"
            items={ai}
            total={sources.length}
            none="The pages mention no AI or ML topics."
          />
        </div>
      )}
      {groups.length > 0 && (
        <Card title="Reported questions">
          <p>
            Choose up to {MAX_CUSTOM_QUESTIONS} questions and answer them in a
            mock interview.
          </p>
          {groups.map(({ label, items }, index) => (
            <details key={label} className="pg-questions" open={index === 0}>
              <summary>
                {label} ({items.length})
              </summary>
              <ul>
                {items.map((question) => (
                  <Question
                    key={question.text}
                    question={question}
                    chosen={chosen.includes(question.text)}
                    full={chosen.length >= MAX_CUSTOM_QUESTIONS}
                    onChoose={() => choose(question.text)}
                  />
                ))}
              </ul>
            </details>
          ))}
          <div className="pg-chosen">
            <span role="status">
              {chosen.length} of {MAX_CUSTOM_QUESTIONS} chosen
            </span>
            <Button
              disabled={!chosen.length}
              onClick={() => onPractise("", "custom", chosen)}
            >
              Practise chosen questions
            </Button>
          </div>
        </Card>
      )}
      {more.length > 0 && (
        <Card title="More places to look">
          <p>
            These sites were not read, because their questions are for members
            or may not be copied.
          </p>
          <Links items={more} />
        </Card>
      )}
      {sources.length > 0 && (
        <Card title="Pages this comes from">
          <Links items={sources} />
        </Card>
      )}
    </>
  );
}
