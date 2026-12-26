import type { PlannedSkill } from "../../api/coaching";
import { Ring, type RingPart } from "../ui/Ring";

const GROUPS: { status: string; label: string; tone: RingPart["tone"] }[] = [
  { status: "SUPPORTED", label: "Confirmed", tone: "good" },
  { status: "PARTIALLY_SUPPORTED", label: "Mentioned", tone: "warn" },
  { status: "UNVERIFIED", label: "Not seen yet", tone: "unknown" },
];

/** How much of the role's skill list the resume shows. */
export function SkillGap({ skills }: { skills: PlannedSkill[] }) {
  const groups = GROUPS.map((group) => ({
    ...group,
    count: skills.filter((skill) => skill.resume_status === group.status)
      .length,
  }));
  return (
    <div className="pg-gap">
      <Ring
        parts={groups.map(({ count, tone }) => ({
          share: skills.length ? (count / skills.length) * 100 : 0,
          tone,
        }))}
        label={groups
          .map(({ count, label }) => `${label}: ${count}`)
          .join(", ")}
      >
        <strong>{skills.length}</strong>
        <small>skills</small>
      </Ring>
      <ul>
        {groups.map(({ count, label, tone }) => (
          <li key={label} className={`pg-${tone}`}>
            {label} <strong>{count}</strong>
          </li>
        ))}
      </ul>
      <p className="pg-note">
        Based on your resume. “Not seen yet” means we have no evidence, not that
        you lack the skill.
      </p>
    </div>
  );
}
