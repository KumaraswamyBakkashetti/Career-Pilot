import {
  correctInterviewTranscript,
  type InterviewType,
} from "../api/interview";
import { InterviewReflection } from "./InterviewReflection";
import { STAGE_LABELS } from "./interviewRounds";
import { InterviewSetup } from "./InterviewSetup";
import { LiveInterview } from "./LiveInterview";
import { StudioHeader } from "./studio/StudioHeader";
import { useStructuredInterview } from "./useStructuredInterview";
import "./interview-studio.css";
import "./interview-setup.css";
import "./interview-live.css";

export function StructuredInterview({
  token,
  onClose,
  onSinglePractice,
  displayName = "",
  initialSkill,
  initialType,
  initialQuestions,
  onPractise,
}: {
  token: string;
  onClose: () => void;
  onSinglePractice: () => void;
  displayName?: string;
  /** The skill to preselect for the technical round. */
  initialSkill?: string;
  initialType?: InterviewType;
  /** Filled in for a custom interview. */
  initialQuestions?: string[];
  onPractise?: (skillId: string) => void;
}) {
  const { setup, live, started, results } = useStructuredInterview(
    token,
    displayName,
    initialSkill,
    initialType,
    initialQuestions,
  );

  if (results)
    return (
      <InterviewReflection
        token={token}
        sessionId={results.sessionId}
        autoScore
        roleName={results.roleName}
        backLabel="Back to interview setup"
        notice={results.notice}
        onSave={async (edited) => {
          await correctInterviewTranscript(
            token,
            results.sessionId,
            edited.map((turn) => turn.answer),
          );
          results.clearNotice();
        }}
        initialTurns={results.turns.map((turn) => ({
          ...turn,
          label: STAGE_LABELS[turn.stage],
        }))}
        onClose={onClose}
        onBack={results.close}
        onPractise={onPractise}
      />
    );
  if (started) return <LiveInterview interview={live} onClose={onClose} />;
  return (
    <section
      className="voice-studio structured-interview"
      aria-labelledby="structured-title"
    >
      <div className="iv-page">
        <StudioHeader
          title="Interview practice"
          closeLabel="Close interview studio"
          onClose={onClose}
        />
        <InterviewSetup {...setup} onSinglePractice={onSinglePractice} />
      </div>
    </section>
  );
}
