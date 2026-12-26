import { useState } from "react";
import { ResumePanel } from "../profile/ResumePanel";
import { SkillsPanel } from "../profile/SkillsPanel";
import { Tabs } from "../ui/Tabs";
import type { PageProps } from "./PageProps";
import { PageHead } from "./parts";

export function ResumePage({ records }: PageProps) {
  const [tab, setTab] = useState<"resume" | "skills">("resume");
  const toReview = records.evidence.filter(
    (item) => item.verification_status === "EXTRACTED",
  ).length;
  return (
    <>
      <PageHead
        title="Resume & evidence"
        intro="Your resume stays private. Confirm the skills we found before they count."
      />
      {records.error && (
        <p className="pg-alert" role="alert">
          {records.error}
        </p>
      )}
      <Tabs
        label="Resume sections"
        value={tab}
        onChange={setTab}
        items={[
          { id: "resume", label: "Resume" },
          {
            id: "skills",
            label: toReview ? `Skills (${toReview} to review)` : "Skills",
          },
        ]}
      >
        {tab === "resume" ? (
          <ResumePanel records={records} />
        ) : (
          <SkillsPanel records={records} />
        )}
      </Tabs>
    </>
  );
}
