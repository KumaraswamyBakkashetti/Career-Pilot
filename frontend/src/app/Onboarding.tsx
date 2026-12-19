import { useState } from "react";
import { ApiError } from "../api/client";
import type { Entity } from "../api/knowledge";
import {
  completeOnboarding,
  uploadResume,
  type Profile,
  type Resume,
} from "../api/student";
import { preparePhoto } from "./profilePhoto";
import {
  ArrowRightIcon,
  CompassIcon,
  DocumentIcon,
  SparkleIcon,
} from "./ui/Icons";
import "./onboarding.css";

export function Onboarding({
  token,
  profile,
  roles,
  knowledgeAvailable,
  onRetryRoles,
  onComplete,
  onResume,
  onSignOut,
}: {
  token: string;
  profile: Profile;
  roles: Entity[];
  knowledgeAvailable: boolean;
  onRetryRoles: () => Promise<void>;
  onComplete: (profile: Profile) => void;
  onResume: (resume: Resume) => Promise<void>;
  onSignOut: () => void;
}) {
  const [step, setStep] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [primary, setPrimary] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [resume, setResume] = useState<Resume | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function toggleRole(id: string) {
    const next = selected.includes(id)
      ? selected.filter((value) => value !== id)
      : [...selected, id];
    setSelected(next);
    if (!next.includes(primary)) setPrimary(next[0] ?? "");
    setError("");
  }
  async function choosePhoto(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      setPhoto(await preparePhoto(file));
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Could not read this photo.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function chooseResume(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const uploaded = await uploadResume(token, file);
      setResume(uploaded);
      await onResume(uploaded);
    } catch {
      setError(
        "Could not upload the resume. Check that it is a supported PDF or DOCX, or skip for now.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function finish() {
    if (!selected.length || !primary || busy) return;
    setBusy(true);
    setError("");
    try {
      onComplete(await completeOnboarding(token, selected, primary, photo));
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.code === "TARGET_ROLE_NOT_FOUND"
          ? "One of your selected roles is unavailable. Go back and choose again."
          : "Setup could not be saved. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="onboarding">
      <aside className="onboarding-side">
        <div className="onboarding-brand">
          <span>
            <SparkleIcon size={20} />
          </span>{" "}
          CareerPilot
        </div>
        <div className="onboarding-side-copy">
          <p>YOUR CAREER SPACE</p>
          <h1>
            Let’s make this
            <br />
            <em>yours.</em>
          </h1>
          <p>
            A few details now will help shape a more useful experience for you.
          </p>
        </div>
        <div className="onboarding-steps">
          {[
            "Choose your direction",
            "Add a photo",
            "Bring your experience",
          ].map((label, index) => (
            <div
              key={label}
              className={
                index === step ? "current" : index < step ? "complete" : ""
              }
            >
              <span>{index < step ? "✓" : `0${index + 1}`}</span>
              <div>
                <strong>{label}</strong>
                <small>{index === 0 ? "Required" : "Optional"}</small>
              </div>
            </div>
          ))}
        </div>
        <button
          type="button"
          className="onboarding-signout"
          disabled={busy}
          onClick={onSignOut}
        >
          Sign out
        </button>
      </aside>
      <section
        className="onboarding-content"
        aria-labelledby="onboarding-title"
      >
        <header>
          <span>YOUR WORKSPACE / SETUP</span>
          <span>STEP {step + 1} OF 3</span>
        </header>
        <div className="onboarding-main">
          <p className="onboarding-kicker">
            GOOD TO MEET YOU, {profile.display_name.toUpperCase()}
          </p>
          {step === 0 && (
            <>
              <h2 id="onboarding-title">Where do you want to go?</h2>
              <p>
                Choose at least one role you’re interested in. You can make one
                your primary direction.
              </p>
              {!knowledgeAvailable && (
                <p className="onboarding-message" role="alert">
                  Career roles are unavailable. Check the backend and knowledge
                  graph, then try again.
                </p>
              )}
              {roles.length === 0 ? (
                <div className="onboarding-empty">
                  <p>
                    {knowledgeAvailable
                      ? "No career roles are available yet."
                      : "We couldn’t load career roles."}
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      void onRetryRoles().finally(() => setBusy(false));
                    }}
                  >
                    Retry loading roles
                  </button>
                </div>
              ) : (
                <div className="onboarding-roles">
                  {roles.map((role) => (
                    <label
                      key={role.id}
                      className={selected.includes(role.id) ? "selected" : ""}
                    >
                      <input
                        type="checkbox"
                        checked={selected.includes(role.id)}
                        onChange={() => toggleRole(role.id)}
                      />
                      <span className="onboarding-role-icon">
                        <CompassIcon size={17} />
                      </span>
                      <span>
                        <strong>{role.name}</strong>
                        <small>{role.description}</small>
                      </span>
                    </label>
                  ))}
                </div>
              )}
              {selected.length > 1 && (
                <label className="onboarding-field">
                  Primary role for interviews
                  <select
                    value={primary}
                    onChange={(event) => setPrimary(event.target.value)}
                  >
                    {selected.map((id) => (
                      <option key={id} value={id}>
                        {roles.find((role) => role.id === id)?.name ?? id}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="onboarding-actions">
                <span>
                  {selected.length
                    ? `${selected.length} selected`
                    : "Select at least one role"}
                </span>
                <button
                  type="button"
                  disabled={!selected.length || busy}
                  onClick={() => setStep(1)}
                >
                  Continue <ArrowRightIcon size={15} />
                </button>
              </div>
            </>
          )}
          {step === 1 && (
            <>
              <h2 id="onboarding-title">Make it feel like you.</h2>
              <p>Add a profile photo if you’d like. You can skip this step.</p>
              <div className="onboarding-photo">
                {photo ? (
                  <img src={photo} alt="Selected profile photo preview" />
                ) : (
                  <span>
                    {profile.display_name.trim().charAt(0).toUpperCase()}
                  </span>
                )}
                <div>
                  <strong>Your profile photo</strong>
                  <small>JPEG, PNG, or WebP · up to 5 MB</small>
                  <label className="onboarding-upload">
                    Choose photo
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={busy}
                      onChange={(event) =>
                        void choosePhoto(event.target.files?.[0])
                      }
                    />
                  </label>
                  {photo && (
                    <button
                      type="button"
                      className="onboarding-text"
                      onClick={() => setPhoto(null)}
                    >
                      Remove photo
                    </button>
                  )}
                </div>
              </div>
              <p className="onboarding-note">
                Your photo is stored with your private profile. It is cropped to
                a square before upload.
              </p>
              <div className="onboarding-actions">
                <button
                  type="button"
                  className="onboarding-back"
                  disabled={busy}
                  onClick={() => setStep(0)}
                >
                  ← Back
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setError("");
                    setStep(2);
                  }}
                >
                  {photo ? "Continue →" : "Skip for now →"}
                </button>
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <h2 id="onboarding-title">Bring your experience.</h2>
              <p>
                A resume helps CareerPilot identify evidence and ask more
                relevant project questions. You can add it later.
              </p>
              <div className="onboarding-resume">
                <span>
                  <DocumentIcon size={20} />
                </span>
                <div>
                  <strong>
                    {resume ? resume.original_filename : "Add your resume"}
                  </strong>
                  <small>
                    {resume
                      ? `Upload status: ${resume.status.replaceAll("_", " ")}`
                      : "PDF or DOCX · up to 5 MB"}
                  </small>
                </div>
                <label className="onboarding-upload">
                  {resume ? "Choose another" : "Upload resume"}
                  <input
                    type="file"
                    accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    disabled={busy}
                    onChange={(event) =>
                      void chooseResume(event.target.files?.[0])
                    }
                  />
                </label>
              </div>
              <p className="onboarding-note">
                A resume is needed for the structured interview. Extracted
                skills remain unconfirmed until you review them.
              </p>
              <div className="onboarding-actions">
                <button
                  type="button"
                  className="onboarding-back"
                  disabled={busy}
                  onClick={() => setStep(1)}
                >
                  ← Back
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void finish()}
                >
                  {busy
                    ? "Saving…"
                    : resume
                      ? "Finish setup →"
                      : "Skip and finish →"}
                </button>
              </div>
            </>
          )}
          {error && (
            <p className="onboarding-message" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer>✦ &nbsp; CAREERPILOT / YOUR SPACE TO GROW</footer>
      </section>
    </main>
  );
}
