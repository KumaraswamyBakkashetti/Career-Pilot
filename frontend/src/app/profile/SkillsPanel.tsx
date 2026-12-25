import { useState } from "react";
import { statusLabel } from "../statusLabel";
import { Button } from "../ui/Button";
import { SparkleIcon } from "../ui/Icons";
import type { StudentRecords } from "../useStudentRecords";

type Filter = "ALL" | "EXTRACTED" | "CONFIRMED" | "REJECTED";

const evidenceLabel = (status: string) =>
  status === "EXTRACTED" ? "Needs review" : statusLabel(status);

export function SkillsPanel({ records }: { records: StudentRecords }) {
  const { busy, decide, evidence, evidenceReady, resumes, skills } = records;
  const [evidenceFilter, setEvidenceFilter] = useState<Filter>("ALL");
  const count = (status: Filter) =>
    evidence.filter((item) => item.verification_status === status).length;
  const filteredEvidence =
    evidenceFilter === "ALL"
      ? evidence
      : evidence.filter((item) => item.verification_status === evidenceFilter);

  if (!evidenceReady) return <p role="status">Loading your skills…</p>;
  if (evidence.length === 0)
    return (
      <div className="profile-evidence-empty">
        <span aria-hidden="true">
          <SparkleIcon size={20} />
        </span>
        <div>
          <strong>
            {resumes.some((resume) => resume.active)
              ? "No evidence to review yet."
              : "Your evidence will appear here."}
          </strong>
          <p>
            {resumes.some((resume) => resume.active)
              ? "No evidence is currently available from your active resume."
              : "Upload and process a resume to review detected experience and skills."}
          </p>
        </div>
      </div>
    );
  return (
    <div className="review">
      <div className="review-header">
        <div>
          <h3>Review your skills</h3>
          <p className="profile-review-intro">
            Confirm or correct what belongs in your profile.
          </p>
        </div>
        <div
          className="review-filters"
          role="group"
          aria-label="Filter evidence"
        >
          {(
            [
              ["ALL", `All (${evidence.length})`],
              ["EXTRACTED", `Pending (${count("EXTRACTED")})`],
              ["CONFIRMED", `Confirmed (${count("CONFIRMED")})`],
              ["REJECTED", `Rejected (${count("REJECTED")})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={evidenceFilter === key}
              className={evidenceFilter === key ? "active" : ""}
              onClick={() => setEvidenceFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <ul>
        {filteredEvidence.map((item) => (
          <li key={item.evidence_id}>
            <div>
              <div className="review-item-title">
                <strong>{item.skill_name ?? item.raw_text}</strong>
                <span
                  className={`evidence-pill ${item.verification_status.toLowerCase()}`}
                >
                  {evidenceLabel(item.verification_status)}
                </span>
              </div>
              <small>Found in {statusLabel(item.section)}</small>
              <p>{item.evidence_text}</p>
            </div>
            <div className="review-actions">
              {item.verification_status !== "CONFIRMED" && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => decide(item, "CONFIRM")}
                >
                  Confirm
                </Button>
              )}
              {item.verification_status !== "REJECTED" && (
                <Button
                  variant="quiet"
                  disabled={busy}
                  onClick={() => decide(item, "REJECT")}
                >
                  Reject
                </Button>
              )}
              {!item.skill_id && (
                <select
                  aria-label={`Correct ${item.raw_text}`}
                  defaultValue=""
                  onChange={(event) =>
                    event.target.value &&
                    decide(item, "CONFIRM", event.target.value)
                  }
                >
                  <option value="">Match to a known skill…</option>
                  {skills.map((skill) => (
                    <option key={skill.id} value={skill.id}>
                      {skill.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
