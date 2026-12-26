import { useEffect, useState } from "react";
import {
  getPracticePlan,
  type PlannedSkill,
  type PracticePlan as Plan,
} from "../api/coaching";
import { reasonFor, resultFor, STATE_LABELS } from "./planWording";
import { ArrowUpRightIcon } from "./ui/Icons";
import "./practice-plan.css";

const NEXT_ACTIONS = 3;

/** What to practise next and why. Mount it again to load the latest results. */
export function PracticePlan({
  token,
  sessionId,
  onPractise,
}: {
  token: string;
  /** Set on a results page, to say what that interview changed. */
  sessionId?: string;
  onPractise: (skillId: string) => void;
}) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    getPracticePlan(token).then(
      (value) => {
        if (active) setPlan(value);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [token, attempt]);

  const rest = plan?.items.slice(NEXT_ACTIONS) ?? [];
  return (
    <section className="plan" aria-labelledby="plan-title">
      <h2 id="plan-title">What to practise next</h2>
      {failed ? (
        <p className="plan-note" role="status">
          Your practice plan could not be loaded.{" "}
          <button
            type="button"
            className="plan-retry"
            onClick={() => {
              setFailed(false);
              setAttempt((value) => value + 1);
            }}
          >
            Try again
          </button>
        </p>
      ) : !plan ? (
        <p className="plan-note" role="status">
          Loading your practice plan…
        </p>
      ) : (
        <>
          {sessionId && <InterviewEffect plan={plan} sessionId={sessionId} />}
          <ol className="plan-list">
            {plan.items.slice(0, NEXT_ACTIONS).map((skill) => (
              <NextSkill
                key={skill.skill_id}
                skill={skill}
                onPractise={() => onPractise(skill.skill_id)}
              />
            ))}
          </ol>
          {rest.length > 0 && (
            <details className="plan-rest">
              <summary>Other skills for this role ({rest.length})</summary>
              <ul>
                {rest.map((skill) => (
                  <li key={skill.skill_id}>
                    <span>{skill.skill_name}</span>
                    <State skill={skill} />
                  </li>
                ))}
              </ul>
            </details>
          )}
          <p className="plan-note">
            Ordered by how much your role needs each skill and what your
            interviews showed. Results are practice estimates from a checklist,
            not a measure of your level.
          </p>
        </>
      )}
    </section>
  );
}

function InterviewEffect({
  plan,
  sessionId,
}: {
  plan: Plan;
  sessionId: string;
}) {
  const result = plan.items
    .map((skill) => resultFor(skill, sessionId))
    .find(Boolean);
  return (
    <p className="plan-effect" role="status">
      {result
        ? `${result} Your plan is up to date.`
        : "This interview has no result for one of your role's skills, so your plan has not changed."}
    </p>
  );
}

function State({ skill }: { skill: PlannedSkill }) {
  return (
    <span className={`plan-state plan-${skill.state.toLowerCase()}`}>
      {STATE_LABELS[skill.state]}
    </span>
  );
}

function NextSkill({
  skill,
  onPractise,
}: {
  skill: PlannedSkill;
  onPractise: () => void;
}) {
  return (
    <li>
      <div className="plan-skill">
        <h3>{skill.skill_name}</h3>
        <State skill={skill} />
      </div>
      <p>{reasonFor(skill)}</p>
      {skill.resources.map((resource) => (
        <a
          key={resource.url}
          href={resource.url}
          target="_blank"
          rel="noreferrer"
        >
          {resource.name} <ArrowUpRightIcon size={13} />
        </a>
      ))}
      <button type="button" className="plan-practise" onClick={onPractise}>
        Practise {skill.skill_name}
      </button>
    </li>
  );
}
