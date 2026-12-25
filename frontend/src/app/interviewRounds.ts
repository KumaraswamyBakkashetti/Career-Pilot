import type { StructuredStage } from "../api/interview";

export const STAGE_LABELS: Record<StructuredStage, string> = {
  introduction: "Introduction",
  introduction_followup: "Introduction follow-up",
  project: "Projects",
  project_followup: "Project follow-up",
  technical: "Role-specific technical",
  technical_followup: "Technical follow-up",
  final: "Final round",
  final_followup: "Final follow-up",
};

export const ROUNDS = [
  { key: "introduction", title: "Introduction", detail: "Background & fit" },
  { key: "project", title: "Projects", detail: "Ownership & design" },
  { key: "technical", title: "Technical", detail: "Role & core skills" },
  { key: "final", title: "Final round", detail: "DSA or AI reasoning" },
] as const;
