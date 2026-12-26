import { TargetRole } from "../profile/TargetRole";
import { Button } from "../ui/Button";
import { CheckCircleIcon } from "../ui/Icons";
import type { PageProps } from "./PageProps";
import { Card, PageHead } from "./parts";

export function ProfilePage({
  token,
  profile,
  records,
  coaching,
  roleName,
  onOpen,
  onPractise,
}: PageProps) {
  const toReview = records.evidence.filter(
    (item) => item.verification_status === "EXTRACTED",
  ).length;
  const resume = records.resumes.find((item) => item.active);
  const practised = coaching.progress.value?.interviews.length ?? 0;
  const steps = [
    {
      title: "Choose a target role",
      detail: roleName || "Use the form below",
      done: !!profile.target_role_id,
    },
    {
      title: "Add your resume",
      detail: resume?.original_filename ?? "PDF or DOCX",
      done: !!resume,
      action: "Open resume",
      go: () => onOpen("resume"),
    },
    {
      title: "Review the skills we found",
      detail: toReview
        ? `${toReview} to review`
        : records.evidence.length
          ? "All reviewed"
          : "After you add a resume",
      done: records.evidence.length > 0 && !toReview,
      action: "Review skills",
      go: () => onOpen("resume"),
    },
    {
      title: "Practise an interview",
      detail: practised ? `${practised} practised` : "By voice or typing",
      done: practised > 0,
      action: "Start an interview",
      go: () => onPractise(),
    },
  ];
  return (
    <>
      <PageHead
        title="My profile"
        intro="Your target role decides which skills and questions you see."
      />
      {records.error && (
        <p className="pg-alert" role="alert">
          {records.error}
        </p>
      )}
      <div className="pg-grid pg-side">
        <Card title={profile.display_name}>
          <ul className="pg-steps">
            {steps.map((step) => (
              <li key={step.title} className={step.done ? "done" : ""}>
                {step.done ? <CheckCircleIcon size={20} /> : <i />}
                <div>
                  <strong>{step.title}</strong>
                  <small>{step.detail}</small>
                </div>
                {!step.done && step.go && (
                  <Button variant="quiet" onClick={step.go}>
                    {step.action}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
        <TargetRole token={token} profile={profile} records={records} />
      </div>
    </>
  );
}
