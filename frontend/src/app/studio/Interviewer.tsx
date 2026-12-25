import { MicIcon, SparkleIcon } from "../ui/Icons";

/** The orb and one line saying what is happening. The stage around it sets the mood. */
export function Interviewer({
  phase,
  listening,
}: {
  phase: string;
  listening: boolean;
}) {
  return (
    <div className="iv-interviewer">
      <div className="iv-orb" aria-hidden="true">
        <span />
        <i>
          <SparkleIcon size={24} />
        </i>
      </div>
      <p className="iv-phase" role="status">
        {listening && <MicIcon size={14} />}
        {phase}
      </p>
    </div>
  );
}
