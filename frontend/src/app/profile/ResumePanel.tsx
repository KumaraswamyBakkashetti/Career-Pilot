import { useState } from "react";
import type { Resume } from "../../api/student";
import { Button } from "../ui/Button";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { FilePicker } from "../ui/FilePicker";
import { DocumentIcon, TrashIcon } from "../ui/Icons";
import type { StudentRecords } from "../useStudentRecords";

export function ResumePanel({ records }: { records: StudentRecords }) {
  const { busy, resumes } = records;
  const [resumeToDelete, setResumeToDelete] = useState<Resume | null>(null);

  // Kept with the list it was chosen for: a finished upload reloads the list and clears it.
  const [chosen, setChosen] = useState<{ file: File; before: Resume[] }>();
  const file = chosen?.before === resumes ? chosen.file : null;

  return (
    <>
      <section className="profile-card" aria-labelledby="resume-card-title">
        <div className="profile-card-icon" aria-hidden="true">
          <DocumentIcon size={18} />
        </div>
        <h3 id="resume-card-title">Your resume</h3>
        <p>
          Bring your experience into your workspace and review the evidence we
          find.
        </p>
        <div className="upload-row">
          <FilePicker
            label="PDF or DOCX resume"
            hint="Up to 5 MB. Click, or drop the file here."
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            current={file?.name}
            disabled={busy}
            onFile={(next) => setChosen({ file: next, before: resumes })}
          />
          <Button
            disabled={busy || !file}
            onClick={() => file && void records.upload(file)}
          >
            {busy && file ? "Uploading…" : "Upload and process"}
          </Button>
        </div>
        {resumes.length > 0 && (
          <>
            <p className="version-note">
              Active resume version:{" "}
              {resumes.find((item) => item.active)?.version ?? "none"} ·{" "}
              {resumes.length} preserved version(s)
            </p>
            <ul className="resume-version-list">
              {resumes.map((item) => (
                <li key={item.resume_id}>
                  <div>
                    <strong>{item.original_filename}</strong>
                    <small>
                      v{item.version} · {item.active ? "Active" : "Archived"}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="resume-delete-btn"
                    disabled={busy}
                    aria-label={`Delete ${item.original_filename} version ${item.version}`}
                    onClick={() => setResumeToDelete(item)}
                  >
                    <TrashIcon size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      {resumeToDelete && (
        <ConfirmDialog
          title="Delete this resume?"
          description={`${resumeToDelete.original_filename} (version ${resumeToDelete.version}) and the skills found in it will be removed. This cannot be undone.`}
          confirmLabel="Delete resume"
          onCancel={() => setResumeToDelete(null)}
          onConfirm={() => {
            const id = resumeToDelete.resume_id;
            setResumeToDelete(null);
            void records.removeResume(id);
          }}
        />
      )}
    </>
  );
}
