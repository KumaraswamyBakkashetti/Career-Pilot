import type { PlannedSkill, SkillState } from "../api/coaching";

export const STATE_LABELS: Record<SkillState, string> = {
  NOT_TESTED: "Not tested yet",
  NEEDS_PRACTICE: "Practise again",
  UNSETTLED: "Mixed results",
  REFRESH: "Worth refreshing",
  ANSWERED_WELL: "Answered well",
};

const IMPORTANCE: Record<string, string> = {
  CORE: "A core skill for your role",
  EXPECTED: "Expected for your role",
  OPTIONAL: "Useful for your role",
};

const RESUME: Record<string, string> = {
  SUPPORTED: "It is confirmed on your resume, so expect questions about it.",
  PARTIALLY_SUPPORTED:
    "Your resume mentions it, but you have not confirmed it.",
  UNVERIFIED: "We have not seen it on your resume or in an interview.",
};

/** Why this skill is in this place, using only the facts the ranking rule used. */
export function reasonFor(skill: PlannedSkill): string {
  const importance = IMPORTANCE[skill.importance] ?? "Listed for your role";
  const missing = (skill.observations[0]?.missing ?? []).join(", ");
  const detail: Record<SkillState, string> = {
    NOT_TESTED: RESUME[skill.resume_status] ?? "",
    NEEDS_PRACTICE: `Not found in your last answer: ${missing}.`,
    UNSETTLED: missing
      ? `Your last two results disagree. Not found in the latest: ${missing}.`
      : "Your last two results disagree. One more good answer would settle it.",
    REFRESH: "You answered well, but that was over two months ago.",
    ANSWERED_WELL: "Your last answer covered most of the checklist.",
  };
  return `${importance}. ${detail[skill.state]}`.trim();
}

/** Compares one interview with the one before it, as checks found and nothing more. */
export function resultFor(skill: PlannedSkill, sessionId: string): string {
  const at = skill.observations.findIndex(
    (item) => item.session_id === sessionId,
  );
  const now = skill.observations[at];
  if (!now) return "";
  const before = skill.observations[at + 1];
  return `This interview tested ${skill.skill_name}: ${now.met} of ${now.total} checks found${
    before ? `, compared with ${before.met} of ${before.total} last time` : ""
  }.`;
}
