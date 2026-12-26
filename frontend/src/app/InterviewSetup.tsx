import type { PlannedSkill } from "../api/coaching";
import type {
  InterviewContext,
  InterviewSession,
  InterviewType,
} from "../api/interview";
import { MicrophoneCheck } from "./MicrophoneCheck";
import {
  INTERVIEW_TYPES,
  MAX_CUSTOM_QUESTIONS,
  TYPE_KEYS,
} from "./interviewRounds";
import { questionLines } from "./interviewWording";
import { STATE_LABELS } from "./planWording";

export type SpeechState = "checking" | "ready" | "unavailable";
export type InterviewPreferences = {
  readAloud: boolean;
  autoFinish: boolean;
  review: boolean;
  typing: boolean;
};

const OPTIONS: {
  key: keyof InterviewPreferences;
  title: string;
  detail: string;
}[] = [
  {
    key: "readAloud",
    title: "Read questions aloud",
    detail: "Uses your browser's voice. Questions are always on screen too.",
  },
  {
    key: "autoFinish",
    title: "Finish when I pause",
    detail: "Ends an answer after five quiet seconds, with a countdown.",
  },
  {
    key: "review",
    title: "Let me check each answer",
    detail: "Fix the transcript before the next question is chosen.",
  },
  {
    key: "typing",
    title: "Type my answers instead",
    detail: "No microphone needed.",
  },
];

export function InterviewSetup({
  context,
  loading,
  error,
  busy,
  speech,
  resumable,
  finalRound,
  onFinalRound,
  skills,
  skillId,
  onSkill,
  type,
  onType,
  ownQuestions,
  onOwnQuestions,
  speechTerms,
  onSpeechTerms,
  confirmed,
  onConfirmed,
  preferences,
  onPreferences,
  onStart,
  onResume,
  onSinglePractice,
}: {
  context: InterviewContext | null;
  loading: boolean;
  error: string;
  busy: boolean;
  speech: SpeechState;
  resumable: InterviewSession | null;
  finalRound: "dsa" | "ai";
  onFinalRound: (value: "dsa" | "ai") => void;
  /** The role's skills, most useful to practise first. */
  skills: PlannedSkill[];
  skillId: string;
  onSkill: (skillId: string) => void;
  type: InterviewType;
  onType: (type: InterviewType) => void;
  /** One question per line. */
  ownQuestions: string;
  onOwnQuestions: (value: string) => void;
  speechTerms: string;
  onSpeechTerms: (value: string) => void;
  confirmed: boolean;
  onConfirmed: (value: boolean) => void;
  preferences: InterviewPreferences;
  onPreferences: (value: InterviewPreferences) => void;
  onStart: () => void;
  onResume: (session: InterviewSession) => void;
  onSinglePractice: () => void;
}) {
  const typing = preferences.typing || speech === "unavailable";
  const { intro, rounds } = INTERVIEW_TYPES[type];
  const custom = type === "custom";
  const hasRound = (key: string) => rounds.some((round) => round.key === key);
  const written = questionLines(ownQuestions).length;
  return (
    <div className="iv-setup">
      <div className="iv-setup-intro">
        <h2 id="structured-title">
          Your interview<span>.</span>
        </h2>
        <p>{intro}</p>
      </div>
      {resumable && (
        <section className="iv-resume" aria-label="Unfinished interview">
          <div>
            <strong>You have an unfinished interview</strong>
            <p>
              {resumable.role_name} · {resumable.turns.length}{" "}
              {resumable.turns.length === 1 ? "answer" : "answers"} saved
            </p>
          </div>
          <button
            type="button"
            className="iv-secondary"
            disabled={busy}
            onClick={() => onResume(resumable)}
          >
            Continue interview
          </button>
        </section>
      )}
      {loading && (
        <p role="status">Loading your selected role and active resume…</p>
      )}
      <fieldset className="iv-types">
        <legend>Interview type</legend>
        {TYPE_KEYS.map((key) => (
          <label key={key}>
            <input
              type="radio"
              name="interview-type"
              checked={type === key}
              onChange={() => onType(key)}
            />
            <span>
              <strong>{INTERVIEW_TYPES[key].title}</strong>
              <small>{INTERVIEW_TYPES[key].detail}</small>
            </span>
          </label>
        ))}
      </fieldset>
      {context && (
        <div className="iv-setup-grid">
          <div className="iv-card">
            <dl className="iv-context">
              <div>
                <dt>Target role</dt>
                <dd>{context.role_name}</dd>
              </div>
              <div>
                <dt>Active resume</dt>
                <dd>{context.resume_name}</dd>
              </div>
            </dl>
            {custom ? (
              <div className="iv-field iv-own">
                <label htmlFor="own-questions">
                  Your questions, one per line
                </label>
                <textarea
                  id="own-questions"
                  rows={6}
                  maxLength={1400}
                  value={ownQuestions}
                  onChange={(event) => onOwnQuestions(event.target.value)}
                  placeholder="e.g. Why do you want to work here?"
                />
                <small role="status">
                  {written} of {MAX_CUSTOM_QUESTIONS} questions. Longer lists
                  are cut to the first {MAX_CUSTOM_QUESTIONS}.
                </small>
              </div>
            ) : (
              <ol className="iv-outline" aria-label="Interview structure">
                {rounds.map((round) => (
                  <li key={round.key}>
                    <strong>{round.title}</strong>
                    <small>
                      {round.key === "final"
                        ? finalRound === "dsa"
                          ? "Two-sum problem & complexity"
                          : "AI & ML reasoning"
                        : round.detail}
                    </small>
                  </li>
                ))}
              </ol>
            )}
            {hasRound("technical") && skills.length > 0 && (
              <label className="iv-field">
                Skill for the technical round{" "}
                <select
                  value={skillId}
                  onChange={(event) => onSkill(event.target.value)}
                >
                  {skills.map((skill, index) => (
                    <option key={skill.skill_id} value={skill.skill_id}>
                      {skill.skill_name} ({STATE_LABELS[skill.state]}
                      {index === 0 && ", suggested"})
                    </option>
                  ))}
                </select>
              </label>
            )}
            {hasRound("final") && (
              <label className="iv-field">
                Final round{" "}
                <select
                  value={finalRound}
                  onChange={(event) =>
                    onFinalRound(event.target.value as "dsa" | "ai")
                  }
                >
                  <option value="dsa">Data structures and algorithms</option>
                  <option value="ai">AI and machine learning</option>
                </select>
              </label>
            )}
            <div className="iv-field">
              <label htmlFor="speech-terms">
                Names and terms for transcription (optional)
              </label>
              <input
                id="speech-terms"
                type="text"
                maxLength={300}
                value={speechTerms}
                onChange={(event) => onSpeechTerms(event.target.value)}
                placeholder="e.g. project or company names"
              />
              <small>
                Helps spell your projects and companies correctly. Your name and
                confirmed skills are included already.
              </small>
            </div>
          </div>
          <div className="iv-card">
            <h3>Before you start</h3>
            <ul className="iv-checks">
              <li
                className={
                  speech === "ready"
                    ? "ready"
                    : speech === "unavailable"
                      ? "problem"
                      : "working"
                }
              >
                <span className="iv-check-dot" aria-hidden="true" />
                <div>
                  <strong>Speech recognition</strong>
                  <small role="status">
                    {speech === "ready"
                      ? "Ready"
                      : speech === "checking"
                        ? "Loading the speech model…"
                        : "Not available, so you will type your answers"}
                  </small>
                </div>
              </li>
              {!typing && <MicrophoneCheck />}
            </ul>
            <fieldset className="iv-options">
              <legend>How you want to answer</legend>
              {OPTIONS.map((option) => {
                const forced =
                  option.key === "typing" && speech === "unavailable";
                return (
                  <label key={option.key}>
                    <input
                      type="checkbox"
                      checked={forced || preferences[option.key]}
                      disabled={forced || (typing && option.key !== "typing")}
                      onChange={(event) =>
                        onPreferences({
                          ...preferences,
                          [option.key]: event.target.checked,
                        })
                      }
                    />
                    <span>
                      <strong>{option.title}</strong>
                      <small>{option.detail}</small>
                    </span>
                  </label>
                );
              })}
            </fieldset>
          </div>
          <details className="iv-card iv-details">
            <summary>What the interviewer knows and how it is used</summary>
            {[
              {
                title: "Confirmed resume skills",
                skills: context.confirmed_skills,
              },
              { title: "Role focus areas", skills: context.role_skills },
            ].map(
              (group) =>
                group.skills.length > 0 && (
                  <div className="iv-skills" key={group.title}>
                    <span>{group.title}</span>
                    <ul>
                      {group.skills.slice(0, 8).map((skill) => (
                        <li key={skill}>{skill}</li>
                      ))}
                    </ul>
                  </div>
                ),
            )}
            <h4>Project context from your resume</h4>
            <p className="iv-excerpt">
              {context.project_excerpt ||
                "No clearly labeled projects section was found. The interviewer will ask you to describe a project instead."}
            </p>
            <p>
              Your role, skills, project text and answers are sent to the
              configured language model to choose questions. It may
              misunderstand your resume; correct it in your answer. The DSA
              round uses a prepared problem and does not run code. Audio is
              never saved.
            </p>
          </details>
          <div className="iv-start">
            <label className="interview-confirm">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => onConfirmed(event.target.checked)}
              />{" "}
              Use this role and resume context for this local interview. My
              resume and answers go to the AI model, and transcripts are saved
              to my private history.
            </label>
            <button
              type="button"
              className="iv-primary"
              disabled={!confirmed || busy || (custom && !written)}
              onClick={onStart}
            >
              Start structured interview →
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <button type="button" className="iv-link" onClick={onSinglePractice}>
        Practice a single question instead ↗
      </button>
    </div>
  );
}
