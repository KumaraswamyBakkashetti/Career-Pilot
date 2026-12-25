import { useState } from "react";
import type { Profile } from "../../api/student";
import { ShieldIcon, SparkleIcon } from "../ui/Icons";
import { Tabs } from "../ui/Tabs";
import type { StudentRecords } from "../useStudentRecords";
import { AccountPanel } from "./AccountPanel";
import { ResumePanel } from "./ResumePanel";
import { RoleFitPanel } from "./RoleFitPanel";
import { SkillsPanel } from "./SkillsPanel";

type ProfileTab = "resume" | "skills" | "fit" | "account";

export function ProfilePage({
  token,
  profile,
  records,
}: {
  token: string;
  profile: Profile;
  records: StudentRecords;
}) {
  const [tab, setTab] = useState<ProfileTab>("resume");
  const { error } = records;
  const toReview = records.evidence.filter(
    (item) => item.verification_status === "EXTRACTED",
  ).length;
  return (
    <section className="student-panel" aria-labelledby="student-title">
      <div className="student-heading profile-overview">
        <div>
          <h2 id="student-title">{profile.display_name}</h2>
          <p>Build a profile that reflects the experience you bring.</p>
        </div>
        <span className="profile-overview-mark" aria-hidden="true">
          <SparkleIcon size={24} />
        </span>
      </div>
      <p className="privacy-note">
        <span aria-hidden="true">
          <ShieldIcon size={16} />
        </span>{" "}
        Your evidence stays private. Review extracted mentions before confirming
        them.
      </p>
      {error && (
        <p className="dash-alert" role="alert">
          {error}
        </p>
      )}

      <Tabs<ProfileTab>
        label="Profile sections"
        value={tab}
        onChange={setTab}
        items={[
          { id: "resume", label: "Resume" },
          {
            id: "skills",
            label: toReview ? `Skills (${toReview} to review)` : "Skills",
          },
          { id: "fit", label: "Role fit" },
          { id: "account", label: "Account" },
        ]}
      >
        {tab === "resume" && <ResumePanel records={records} />}
        {tab === "skills" && <SkillsPanel records={records} />}
        {tab === "fit" && (
          <RoleFitPanel token={token} profile={profile} records={records} />
        )}
        {tab === "account" && <AccountPanel token={token} />}
      </Tabs>
    </section>
  );
}
