import {
  changeSinceLast,
  dayStreak,
  practiceDays,
  roundAverages,
  scoredInterviews,
  type ScoredInterview,
} from "../insights";
import { INTERVIEW_TYPES } from "../interviewRounds";
import { Button } from "../ui/Button";
import { InterviewList } from "./InterviewsPage";
import type { PageProps } from "./PageProps";
import { Card, PageHead, Stat, WhenLoaded } from "./parts";

export function AnalyticsPage({ coaching, onOpen, onPractise }: PageProps) {
  return (
    <>
      <PageHead
        title="Analytics"
        intro="Your own practice results. Scores are checklist estimates from a small local model, not a measure of your level."
      />
      <WhenLoaded
        data={coaching.progress}
        what="progress"
        onRetry={coaching.reload}
      >
        {({ interviews }) => {
          const scored = scoredInterviews(interviews);
          const change = changeSinceLast(scored);
          const averages = roundAverages(interviews);
          return (
            <>
              <dl className="pg-stats">
                <Stat label="Interviews practised" value={interviews.length} />
                <Stat
                  label="Latest score"
                  value={scored.length ? `${scored.at(-1)!.percent}%` : "–"}
                />
                <Stat
                  label="Change since last time"
                  value={
                    change === null ? "–" : `${change > 0 ? "+" : ""}${change}`
                  }
                  note={
                    change === null
                      ? "Needs two scored interviews of one type"
                      : "percentage points, same interview type"
                  }
                />
                <Stat
                  label="Days in a row"
                  value={dayStreak(interviews.map((item) => item.held_at))}
                />
              </dl>
              <div className="pg-grid pg-wide">
                <Card title="Score over time">
                  {scored.length > 0 ? (
                    <ScoreChart scored={scored} />
                  ) : (
                    <div className="pg-empty">
                      <p>Your first scored interview will start this chart.</p>
                      <Button onClick={() => onPractise()}>
                        Start a mock interview
                      </Button>
                    </div>
                  )}
                </Card>
                <Card title="Average by round">
                  {averages.length > 0 ? (
                    <ul className="pg-averages">
                      {averages.map(({ label, average, count }) => (
                        <li key={label}>
                          <span>{label}</span>
                          <b>{average.toFixed(1)} / 10</b>
                          <div className="pg-bar" aria-hidden="true">
                            <span style={{ width: `${average * 10}%` }} />
                          </div>
                          <small>
                            {count} {count === 1 ? "interview" : "interviews"}
                          </small>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="pg-note">No round has a score yet.</p>
                  )}
                </Card>
              </div>
              <Card title="Practice days">
                <PracticeDays dates={interviews.map((item) => item.held_at)} />
              </Card>
              <Card
                title="Interviews"
                action={
                  <Button variant="quiet" onClick={() => onOpen("history")}>
                    Open answers and results
                  </Button>
                }
              >
                <InterviewList interviews={interviews} />
              </Card>
            </>
          );
        }}
      </WhenLoaded>
    </>
  );
}

const WEEKS = 26;

function PracticeDays({ dates }: { dates: string[] }) {
  const days = practiceDays(dates, WEEKS);
  const practised = days.filter(({ count }) => count).length;
  return (
    <>
      <div
        className="pg-days"
        role="img"
        aria-label={`Practised on ${practised} ${practised === 1 ? "day" : "days"} in the last ${WEEKS} weeks`}
      >
        {days.map(({ day, count }) => (
          <i
            key={day.toDateString()}
            data-count={count === null ? "later" : Math.min(count, 3)}
            title={
              count === null
                ? undefined
                : `${day.toLocaleDateString()}: ${count}`
            }
          />
        ))}
      </div>
      <p className="pg-note">
        One column for each of the last {WEEKS} weeks, from Monday to Sunday.
      </p>
    </>
  );
}

const WIDTH = 520;
const HEIGHT = 230;
const LEFT = 46;
const TOP = 14;
const BOTTOM = 30;

function ScoreChart({ scored }: { scored: ScoredInterview[] }) {
  const shown = scored.slice(-12);
  const y = (percent: number) =>
    TOP + (1 - percent / 100) * (HEIGHT - TOP - BOTTOM);
  const x = (index: number) =>
    shown.length === 1
      ? (LEFT + WIDTH) / 2
      : LEFT + 14 + (index * (WIDTH - LEFT - 34)) / (shown.length - 1);
  const day = (item: ScoredInterview) =>
    new Date(item.held_at).toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
    });
  const line = shown
    .map((item, index) => `${x(index)},${y(item.percent)}`)
    .join(" ");
  return (
    <figure className="pg-chart">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`Scores, oldest first: ${shown
          .map((item) => `${day(item)} ${item.percent} percent`)
          .join(", ")}`}
      >
        <defs>
          <linearGradient id="score-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" />
            <stop offset="1" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 50, 100].map((mark) => (
          <g key={mark}>
            <line x1={LEFT} x2={WIDTH} y1={y(mark)} y2={y(mark)} />
            <text x={LEFT - 8} y={y(mark) + 5} textAnchor="end">
              {mark}%
            </text>
          </g>
        ))}
        <polygon
          points={`${x(0)},${y(0)} ${line} ${x(shown.length - 1)},${y(0)}`}
        />
        <polyline pathLength="1" points={line} />
        {shown.map((item, index) => (
          <circle
            key={item.session_id}
            cx={x(index)}
            cy={y(item.percent)}
            r="5"
          >
            <title>
              {INTERVIEW_TYPES[item.interview_type].title}: {item.percent}%
            </title>
          </circle>
        ))}
        <text x={x(0)} y={HEIGHT - 6} textAnchor="middle">
          {day(shown[0]!)}
        </text>
        {shown.length > 1 && (
          <text x={WIDTH - 20} y={HEIGHT - 6} textAnchor="end">
            {day(shown.at(-1)!)}
          </text>
        )}
      </svg>
      <figcaption className="pg-note">
        Different interview types ask different questions, so compare scores
        within one type.
      </figcaption>
    </figure>
  );
}
