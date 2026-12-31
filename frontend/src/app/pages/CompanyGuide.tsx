import { Fragment, useState } from "react";
import {
  getAnswer,
  type CompanyGuide as Guide,
  type Answer,
  type ReportedQuestion,
  type Source,
} from "../../api/company";
import {
  howOften,
  inOrder,
  littleFound,
  pickQuestions,
  properName,
  soonQuestions,
  stagesOf,
  summaryOf,
  type Stage,
} from "../companyPlan";
import { MAX_CUSTOM_QUESTIONS } from "../interviewRounds";
import { Button } from "../ui/Button";
import { CheckCircleIcon, ChevronDownIcon } from "../ui/Icons";
import type { PageProps } from "./PageProps";
import { Card } from "./parts";
import { QuestionHelp } from "./QuestionHelp";
import "./company.css";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const FIRST_TOPICS = 6;
const FIRST_QUESTIONS = 10;

const siteOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");
const counted = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;
const monthOf = (date: string) =>
  new Date(date).toLocaleDateString(undefined, {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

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

function Rounds({
  stages,
  total,
  selected,
  onSelect,
}: {
  stages: Stage[];
  total: number;
  selected: Stage;
  onSelect: (stage: Stage) => void;
}) {
  const step = (stage: Stage, number?: number) => (
    <li key={stage.key} data-stage={stage.key}>
      {number && (
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
          <path
            d={number % 2 ? "M0 0C50 0 50 40 100 40" : "M0 40C50 40 50 0 100 0"}
          />
        </svg>
      )}
      <button
        type="button"
        aria-pressed={stage === selected}
        onClick={() => onSelect(stage)}
      >
        {number && (
          <span className="cg-number" aria-hidden="true">
            {number}
          </span>
        )}
        <strong>{stage.name}</strong>
        <small>
          {!stage.extra &&
            `${howOften(Math.max(...stage.mentioned.map(({ pages }) => pages)), total)} · `}
          {counted(stage.questions.length, "question")}
        </small>
      </button>
    </li>
  );
  const rounds = stages.filter(({ extra }) => !extra);
  const extras = stages.filter(({ extra }) => extra);
  return (
    <nav className="cg-rounds" aria-label="Interview rounds">
      {rounds.length > 0 && (
        <>
          <p>
            Choose a round. This is the usual order, not one the company has
            confirmed.
          </p>
          <ol className="cg-steps">
            {rounds.map((stage, index) => step(stage, index + 1))}
          </ol>
        </>
      )}
      {extras.length > 0 && (
        <>
          <p>
            {rounds.length ? "Optional extras" : "Choose a kind of question"}
          </p>
          <ul className="cg-extras">{extras.map((stage) => step(stage))}</ul>
        </>
      )}
    </nav>
  );
}

function StudyFirst({
  stage: { key, topics },
  total,
  selected,
  onSelect,
}: {
  stage: Stage;
  total: number;
  selected: string;
  onSelect: (topic: string) => void;
}) {
  const [all, setAll] = useState(false);
  return (
    <section className="pg-card cg-study" data-stage={key}>
      <h2>Study first</h2>
      <p>Choose a topic to see its questions.</p>
      <ul>
        {(all ? topics : topics.slice(0, FIRST_TOPICS)).map(
          ({ name, pages, questions }) => (
            <li key={name}>
              <button
                type="button"
                aria-pressed={name === selected}
                onClick={() => onSelect(name === selected ? "" : name)}
              >
                <span>{name}</span>
                <small>
                  {pages === null
                    ? counted(questions, "question")
                    : howOften(pages, total)}
                </small>
                {pages !== null && (
                  <span className="cg-bar" aria-hidden="true">
                    <i style={{ width: `${(pages / total) * 100}%` }} />
                  </span>
                )}
              </button>
            </li>
          ),
        )}
      </ul>
      {topics.length > FIRST_TOPICS && (
        <Button variant="quiet" onClick={() => setAll(!all)}>
          {all ? "Show fewer topics" : `Show all ${topics.length} topics`}
        </Button>
      )}
    </section>
  );
}

function Question({
  question: { text, full_text, kind, topics, url, published, also, names },
  help,
  practised,
  chosen,
  full,
  onChoose,
  onPractise,
}: {
  question: ReportedQuestion;
  help?: () => Promise<Answer>;
  practised: boolean;
  chosen: boolean;
  full: boolean;
  onChoose: () => void;
  onPractise: () => void;
}) {
  const practise = (
    <Button variant="secondary" onClick={onPractise}>
      Practise it
    </Button>
  );
  return (
    <li className={chosen ? "chosen" : ""}>
      <input
        type="checkbox"
        aria-label={`Choose: ${text}`}
        checked={chosen}
        disabled={full && !chosen}
        onChange={onChoose}
      />
      <details>
        <summary>
          <span>
            {text}
            {names && (
              <small className="cg-names">
                Names {names}, so it may come from another company's interview
              </small>
            )}
          </span>
          {practised && (
            <span className="cg-done">
              <CheckCircleIcon size={14} /> Practised
            </span>
          )}
          <ChevronDownIcon size={18} />
        </summary>
        <div className="cg-open">
          {full_text && <p>{full_text}</p>}
          {topics.length > 0 && (
            <ul className="cg-tags" aria-label="Topics">
              {topics.map((topic) => (
                <li key={topic}>{topic}</li>
              ))}
            </ul>
          )}
          {help ? (
            <QuestionHelp personal={kind === "behavioral"} load={help}>
              {practise}
            </QuestionHelp>
          ) : (
            practise
          )}
          <small>
            Reported on{" "}
            <a href={url} target="_blank" rel="noreferrer">
              {siteOf(url)}
            </a>
            {published && `, ${monthOf(published)}`}
            {also.length > 0 && " · Also on "}
            {also.map((link, index) => (
              <Fragment key={link}>
                {index > 0 && ", "}
                <a href={link} target="_blank" rel="noreferrer">
                  {siteOf(link)}
                </a>
              </Fragment>
            ))}
          </small>
        </div>
      </details>
    </li>
  );
}

export function CompanyGuide({
  token,
  guide,
  onAgain,
  onPractise,
}: {
  token: string;
  guide: Guide;
  /** Missing while a search is running. */
  onAgain?: () => void;
  onPractise: PageProps["onPractise"];
}) {
  const { findings, practised, role_name, searched_at } = guide;
  const [stageKey, setStageKey] = useState("");
  const [topic, setTopic] = useState("");
  const [soon, setSoon] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [all, setAll] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [opened] = useState(() => Date.now());
  if (!findings) return null;

  const company = properName(guide.company);
  const { questions, sources, more } = findings;
  const little = littleFound(findings);
  const stages = stagesOf(findings, role_name);
  const stage =
    stages.find(({ key }) => key === stageKey) ??
    stages.find((item) => item.questions.length) ??
    stages[0];
  const planned = !little && !soon && stage;
  const topicPages = planned
    ? stage.topics.find(({ name }) => name === topic)?.pages
    : null;
  const listed = little
    ? inOrder(findings)
    : soon
      ? soonQuestions(stages)
      : (stage?.questions ?? []).filter(
          ({ topics }) => !topic || topics.includes(topic),
        );
  const done = listed.filter(({ text }) => practised.includes(text)).length;
  const picked = pickQuestions(listed, practised);
  const choose = (text: string) =>
    setChosen((now) =>
      now.includes(text) ? now.filter((item) => item !== text) : [...now, text],
    );
  const show = (next: { stage?: string; topic?: string; soon?: boolean }) => {
    setAll(false);
    setTopic(next.topic ?? "");
    if (next.stage) setStageKey(next.stage);
    if (next.soon !== undefined) setSoon(next.soon);
  };

  const title = little
    ? "Reported questions"
    : soon
      ? "Start with these questions"
      : topic || (stage?.name ?? "");
  return (
    <div className="cg">
      <Card
        title={`${company} interviews`}
        className="cg-head"
        action={
          !little && (
            <Button
              variant={soon ? "secondary" : "primary"}
              onClick={() => show({ soon: !soon })}
            >
              {soon ? "Show the full plan" : "My interview is soon"}
            </Button>
          )
        }
      >
        <p className="cg-role">{role_name}</p>
        {little ? (
          <p className="pg-alert">
            {sources.length
              ? `Very little is written about interviews at ${company}, so treat this as a hint only.`
              : `No public page about interviews at ${company} was found. Check the spelling, or practise for your role instead.`}
          </p>
        ) : (
          <p className="cg-summary">{summaryOf(stages, findings)}</p>
        )}
        {little && (
          <Button onClick={() => onPractise("", "full")}>
            Practise for {role_name}
          </Button>
        )}
        {sources.length + more.length > 0 && (
          <div className="cg-based">
            <span>
              Based on {counted(sources.length, "public page")}
              {searched_at && ` · ${monthOf(searched_at)}`}
            </span>
            <button
              type="button"
              aria-expanded={showSources}
              onClick={() => setShowSources(!showSources)}
            >
              {showSources ? "Hide sources" : "See sources"}
            </button>
            {onAgain &&
              searched_at &&
              opened - Date.parse(searched_at) > WEEK_MS && (
                <button type="button" onClick={onAgain}>
                  Search again
                </button>
              )}
            <span>
              Many are written by interview preparation sites, not by
              candidates. Nothing here comes from {company}.
            </span>
          </div>
        )}
        {guide.error && searched_at && (
          <p className="pg-alert">
            A newer search is not possible right now, so these are the results
            from {monthOf(searched_at)}.
          </p>
        )}
        {showSources && (
          <div className="cg-sources">
            {sources.length > 0 && (
              <section>
                <h3>Pages this comes from</h3>
                <Links items={sources} />
              </section>
            )}
            {more.length > 0 && (
              <section>
                <h3>More places to look</h3>
                <p>
                  These sites were not read, because their questions are for
                  members or may not be copied.
                </p>
                <Links items={more} />
              </section>
            )}
          </div>
        )}
      </Card>

      {planned && (
        <Rounds
          stages={stages}
          total={sources.length}
          selected={stage}
          onSelect={({ key }) => show({ stage: key })}
        />
      )}
      {(questions.length > 0 || planned) && (
        <div
          className={planned && stage.topics.length ? "cg-columns" : undefined}
        >
          {planned && stage.topics.length > 0 && (
            <StudyFirst
              key={stage.key}
              stage={stage}
              total={sources.length}
              selected={topic}
              onSelect={(name) => show({ topic: name })}
            />
          )}
          <section
            className="pg-card cg-practise"
            data-stage={planned ? stage.key : "all"}
            aria-labelledby="cg-practise"
          >
            <header>
              <div>
                <h2 id="cg-practise">{title}</h2>
                <p>
                  {soon &&
                    "A few from every round, to do first when time is short."}
                  {planned &&
                    (topic
                      ? topicPages
                        ? `Mentioned on ${topicPages} of ${counted(sources.length, "page")}.`
                        : "Counted from the reported questions only."
                      : stage.about)}
                </p>
              </div>
              {picked.length > 1 && (
                <Button onClick={() => onPractise("", "custom", picked)}>
                  Practise {picked.length} for me
                </Button>
              )}
            </header>
            {planned && !topic && stage.mentioned.length > 0 && (
              <p className="cg-evidence">
                {stage.mentioned
                  .map(({ name, pages }) => `${name}: ${pages}`)
                  .join(" · ")}{" "}
                of {counted(sources.length, "page")}
              </p>
            )}
            {listed.length > 0 ? (
              <>
                <div className="cg-progress">
                  <span role="status">
                    {done} of {counted(listed.length, "question")} practised
                  </span>
                  <span className="cg-bar" aria-hidden="true">
                    <i style={{ width: `${(done / listed.length) * 100}%` }} />
                  </span>
                </div>
                <ul className="cg-questions">
                  {(all ? listed : listed.slice(0, FIRST_QUESTIONS)).map(
                    (question) => (
                      <Question
                        key={question.text}
                        question={question}
                        help={
                          guide.answers
                            ? () =>
                                getAnswer(token, guide.guide_id, question.text)
                            : undefined
                        }
                        practised={practised.includes(question.text)}
                        chosen={chosen.includes(question.text)}
                        full={chosen.length >= MAX_CUSTOM_QUESTIONS}
                        onChoose={() => choose(question.text)}
                        onPractise={() =>
                          onPractise("", "custom", [question.text])
                        }
                      />
                    ),
                  )}
                </ul>
                {listed.length > FIRST_QUESTIONS && (
                  <Button variant="quiet" onClick={() => setAll(!all)}>
                    {all
                      ? "Show fewer questions"
                      : `Show all ${listed.length} questions`}
                  </Button>
                )}
              </>
            ) : (
              <p role="status">
                No exact question was found here, so study the topic itself.
              </p>
            )}
            {chosen.length > 0 && (
              <div className="cg-chosen">
                <span role="status">
                  {chosen.length} of {MAX_CUSTOM_QUESTIONS} chosen
                </span>
                <Button variant="quiet" onClick={() => setChosen([])}>
                  Clear
                </Button>
                <Button onClick={() => onPractise("", "custom", chosen)}>
                  Practise chosen questions
                </Button>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
