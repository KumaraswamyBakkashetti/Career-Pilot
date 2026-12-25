import { useEffect, useState, type FormEvent } from "react";
import { ApiError, COOKIE_SESSION } from "../api/client";
import { InterviewPractice } from "./InterviewPractice";
import { StructuredInterview } from "./StructuredInterview";
import { InterviewHistory } from "./InterviewHistory";
import { StudentDashboard, type DashboardView } from "./StudentDashboard";
import { Onboarding } from "./Onboarding";
import { RoleInterests } from "./RoleInterests";
import {
  ArrowRightIcon,
  CompassIcon,
  DocumentIcon,
  ShieldIcon,
  SparkleIcon,
  TrashIcon,
} from "./ui/Icons";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";
import { Tabs } from "./ui/Tabs";
import { ConfirmDialog } from "./ui/ConfirmDialog";
import "./auth.css";
import { getRoles, getSkills, type Entity } from "../api/knowledge";
import {
  authenticate,
  decideEvidence,
  deleteResume,
  endSession,
  getEvidence,
  getProfile,
  getResumes,
  runGap,
  updateProfile,
  uploadResume,
  type Evidence,
  type GapRun,
  type Profile,
  type Resume,
} from "../api/student";

// Only records that a session may exist; the credential stays in an HttpOnly cookie.
const SESSION_HINT = "careerpilot.session";
const sessionHint = {
  exists: () => {
    try {
      return window.localStorage.getItem(SESSION_HINT) === "1";
    } catch {
      return false;
    }
  },
  set: (active: boolean) => {
    try {
      if (active) window.localStorage.setItem(SESSION_HINT, "1");
      else window.localStorage.removeItem(SESSION_HINT);
    } catch {
      // Storage can be blocked; signing in still works for this page.
    }
  },
};

type ProfileTab = "resume" | "skills" | "fit";

const statusLabel = (value: string) => {
  const text = value.replaceAll("_", " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const evidenceLabel = (status: string) =>
  status === "EXTRACTED" ? "Needs review" : statusLabel(status);

const errorMessage = (error: unknown) =>
  error instanceof ApiError
    ? error.code === "DEPENDENCY_UNAVAILABLE"
      ? "Private student services are temporarily unavailable."
      : error.code === "INVALID_CREDENTIALS"
        ? "That email and password did not match. Please try again."
        : error.code === "ACCOUNT_EXISTS"
          ? "An account with that email already exists. Try signing in."
          : error.code === "RATE_LIMITED"
            ? "Too many attempts. Please wait a few minutes and try again."
            : "The request could not be completed. Check the supplied information."
    : "The request could not be completed.";

export function StudentWorkspace({
  onAuthChange,
}: { onAuthChange?: (signedIn: boolean) => void } = {}) {
  const [token, setToken] = useState("");
  const [restoring, setRestoring] = useState(sessionHint.exists);
  const [mode, setMode] = useState<"register" | "token">("token");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [roles, setRoles] = useState<Entity[]>([]);
  const [skills, setSkills] = useState<Entity[]>([]);
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [gap, setGap] = useState<GapRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [interviewOpen, setInterviewOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [singlePractice, setSinglePractice] = useState(false);
  const [profileTab, setProfileTab] = useState<ProfileTab>("resume");
  const [resumeToDelete, setResumeToDelete] = useState<Resume | null>(null);
  const [loading, setLoading] = useState(true);
  const [evidenceReady, setEvidenceReady] = useState(false);
  const [resumeReady, setResumeReady] = useState(false);
  const [knowledgeAvailable, setKnowledgeAvailable] = useState(true);
  const [rolesAvailable, setRolesAvailable] = useState(true);
  const [dashboardView, setDashboardView] = useState<DashboardView>("home");
  const [evidenceFilter, setEvidenceFilter] = useState<
    "ALL" | "EXTRACTED" | "CONFIRMED" | "REJECTED"
  >("ALL");

  useEffect(() => {
    const onPopState = () => {
      const hash = window.location.hash;
      if (hash === "#interview") {
        setHistoryOpen(false);
        setInterviewOpen(true);
      } else if (hash === "#history") {
        setInterviewOpen(false);
        setHistoryOpen(true);
      } else {
        setInterviewOpen(false);
        setHistoryOpen(false);
        setSinglePractice(false);
        if (hash === "#profile") setDashboardView("profile");
        else if (hash === "#knowledge") setDashboardView("knowledge");
        else setDashboardView("home");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!restoring) return;
    let live = true;
    getProfile(COOKIE_SESSION)
      .then(
        () => {
          if (!live) return;
          const hash = window.location.hash;
          if (hash === "#profile") setDashboardView("profile");
          else if (hash === "#knowledge") setDashboardView("knowledge");
          else if (hash === "#history") setHistoryOpen(true);
          setToken(COOKIE_SESSION);
          onAuthChange?.(true);
        },
        (failure: unknown) => {
          if (!live) return;
          if (failure instanceof ApiError && failure.status === 401)
            sessionHint.set(false);
          else
            setError(
              "We could not restore your session. Please sign in again.",
            );
        },
      )
      .finally(() => {
        if (live) setRestoring(false);
      });
    return () => {
      live = false;
    };
  }, [restoring, onAuthChange]);

  const pushHash = (hash: string) => {
    if (window.location.hash !== hash) {
      window.history.pushState(null, "", hash || "#dashboard");
    }
  };

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    Promise.allSettled([
      getProfile(token),
      getRoles(controller.signal),
      getSkills(controller.signal),
      getResumes(token),
    ]).then(
      ([student, rolePage, skillPage, resumeList]) => {
        if (controller.signal.aborted) return;
        if (student.status === "fulfilled") setProfile(student.value);
        else
          setError(
            "Your profile could not be loaded. Please try signing in again.",
          );
        if (rolePage.status === "fulfilled") setRoles(rolePage.value.items);
        setRolesAvailable(rolePage.status === "fulfilled");
        if (skillPage.status === "fulfilled") setSkills(skillPage.value.items);
        setKnowledgeAvailable(
          rolePage.status === "fulfilled" && skillPage.status === "fulfilled",
        );
        if (resumeList.status === "fulfilled") {
          setResumeReady(true);
          setResumes(resumeList.value);
          const active = resumeList.value.find((item) => item.active);
          if (active) {
            getEvidence(token, active.resume_id).then(
              (items) => {
                if (!controller.signal.aborted) {
                  setEvidence(items);
                  setEvidenceReady(true);
                }
              },
              () => {
                if (!controller.signal.aborted)
                  setError("Evidence could not be loaded.");
              },
            );
          } else setEvidenceReady(true);
        } else setError("Your resumes could not be loaded.");
        setLoading(false);
      },
      (failure: unknown) =>
        !controller.signal.aborted && setError(errorMessage(failure)),
    );
    return () => controller.abort();
  }, [token]);

  const submitAuth = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    const body: Record<string, string> = {
      email: String(data.get("email")),
      password: String(data.get("password")),
    };
    if (mode === "register")
      body.display_name = String(data.get("display_name"));
    try {
      setToken(await authenticate(mode, body));
      sessionHint.set(true);
      onAuthChange?.(true);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const signOut = () => {
    sessionHint.set(false);
    void endSession().catch(() => {
      setError(
        "We could not reach the server to finish signing out. Close this browser if you are on a shared computer.",
      );
    });
    setToken("");
    setProfile(null);
    setRoles([]);
    setSkills([]);
    setResumes([]);
    setEvidence([]);
    setGap(null);
    setError("");
    setEvidenceReady(false);
    setLoading(true);
    setResumeReady(false);
    setRolesAvailable(true);
    setInterviewOpen(false);
    setSinglePractice(false);
    setHistoryOpen(false);
    setDashboardView("home");
    setProfileTab("resume");
    setResumeToDelete(null);
    if (window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    onAuthChange?.(false);
  };

  if (restoring)
    return (
      <main className="auth-page">
        <section className="auth-main">
          <p role="status">Restoring your workspace…</p>
        </section>
      </main>
    );

  if (!token)
    return (
      <main className="auth-page">
        <aside className="auth-story">
          <div className="auth-brand">
            <span aria-hidden="true">
              <SparkleIcon size={20} />
            </span>{" "}
            CareerPilot
          </div>
          <div className="auth-story-content">
            <p className="auth-kicker">
              YOUR CAREER, IN MOTION <span>✳</span>
            </p>
            <h1>
              Make the next
              <br />
              move <em>yours.</em>
            </h1>
            <p>
              Build your confidence, find your direction, and prepare for the
              opportunities ahead.
            </p>
            <div className="auth-story-rule" />
            <div className="auth-story-quote">
              <span aria-hidden="true">
                <SparkleIcon size={20} />
              </span>
              <div>
                <strong>A little practice changes everything.</strong>
                <small>YOUR SPACE TO LEARN AND GROW</small>
              </div>
            </div>
          </div>
          <div className="auth-story-foot">
            <span>CAREERPILOT / YOUR CAREER SPACE</span>
            <span>✧</span>
          </div>
        </aside>
        <section className="auth-main" aria-labelledby="student-title">
          <div className="auth-mobile-brand">
            <span aria-hidden="true">
              <SparkleIcon size={18} />
            </span>{" "}
            CareerPilot
          </div>
          <div className="auth-form-wrap">
            <div className="auth-emblem" aria-hidden="true">
              <SparkleIcon size={22} />
            </div>
            <p className="auth-form-kicker">YOUR CAREER SPACE</p>
            <h2 id="student-title">
              {mode === "register" ? "Let's get started." : "Welcome back."}
            </h2>
            <p className="auth-subtitle">
              {mode === "register"
                ? "Create your workspace and take the next step, your way."
                : "Sign in to pick up where you left off."}
            </p>
            <form onSubmit={submitAuth} className="auth-form">
              {mode === "register" && (
                <Field
                  label="Display name"
                  name="display_name"
                  required
                  maxLength={80}
                  autoComplete="name"
                  placeholder="Your name"
                />
              )}
              <Field
                label="Email"
                name="email"
                type="email"
                required
                autoComplete="email"
                placeholder="you@example.com"
              />
              <Field
                key={mode}
                label="Password"
                name="password"
                type="password"
                minLength={mode === "register" ? 12 : 1}
                required
                autoComplete={
                  mode === "register" ? "new-password" : "current-password"
                }
                placeholder={
                  mode === "register"
                    ? "At least 12 characters"
                    : "Enter your password"
                }
              />
              {error && (
                <p role="alert" className="auth-error">
                  {error}
                </p>
              )}
              <button className="auth-submit" disabled={busy}>
                {busy
                  ? "Please wait…"
                  : mode === "register"
                    ? "Create private workspace"
                    : "Sign in"}{" "}
                <span aria-hidden="true">
                  <ArrowRightIcon size={16} />
                </span>
              </button>
            </form>
            <button
              className="auth-toggle"
              onClick={() => {
                setError("");
                setMode(mode === "register" ? "token" : "register");
              }}
            >
              {mode === "register"
                ? "Already registered? Sign in"
                : "New to CareerPilot? Create an account"}
            </button>
            <div className="auth-privacy">
              <span aria-hidden="true">
                <ShieldIcon size={18} />
              </span>
              <p>
                <strong>A space that's yours.</strong>
                <br />
                Your student profile and resume evidence are private to your
                account.
              </p>
            </div>
          </div>
          <p className="auth-foot">
            ✦ &nbsp; CareerPilot &nbsp; / &nbsp; YOUR SPACE TO GROW
          </p>
        </section>
      </main>
    );

  if (loading && !profile)
    return (
      <main className="auth-page">
        <section className="auth-main">
          <div className="auth-form-wrap">
            <h2>Preparing your workspace…</h2>
            <p role="status">Loading your profile.</p>
          </div>
        </section>
      </main>
    );
  if (!profile)
    return (
      <main className="auth-page">
        <section className="auth-main">
          <div className="auth-form-wrap">
            <h2>Your workspace is unavailable.</h2>
            <p role="alert">{error || "Your profile could not be loaded."}</p>
            <button type="button" onClick={signOut}>
              Return to sign in
            </button>
          </div>
        </section>
      </main>
    );
  if (!profile.onboarding_completed)
    return (
      <Onboarding
        token={token}
        profile={profile}
        roles={roles}
        knowledgeAvailable={rolesAvailable}
        onSignOut={signOut}
        onComplete={setProfile}
        onRetryRoles={async () => {
          try {
            const page = await getRoles();
            setRoles(page.items);
            setRolesAvailable(true);
          } catch {
            setRolesAvailable(false);
          }
        }}
        onResume={async (uploaded) => {
          try {
            const list = await getResumes(token);
            setResumes(list);
            setResumeReady(true);
            setEvidence(await getEvidence(token, uploaded.resume_id));
            setEvidenceReady(true);
          } catch {
            setError(
              "Resume uploaded, but the evidence could not be loaded. Check your profile later.",
            );
          }
        }}
      />
    );

  const upload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get("resume");
    if (!(file instanceof File) || file.size === 0) return;
    setBusy(true);
    setError("");
    try {
      const value = await uploadResume(token, file);
      const list = await getResumes(token);
      setResumes(list);
      setResumeReady(true);
      setEvidence(await getEvidence(token, value.resume_id));
      setEvidenceReady(true);
      setGap(null);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };
  const decide = async (
    item: Evidence,
    action: "CONFIRM" | "REJECT",
    corrected?: string,
  ) => {
    setBusy(true);
    try {
      const value = await decideEvidence(
        token,
        item.evidence_id,
        action,
        corrected,
      );
      setEvidence((current) =>
        current.map((entry) =>
          entry.evidence_id === value.evidence_id ? value : entry,
        ),
      );
      setGap(null);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };
  const selectRole = async (roleId: string) => {
    try {
      setProfile(await updateProfile(token, { target_role_id: roleId }));
      setGap(null);
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };
  const analyze = async () => {
    setBusy(true);
    try {
      setGap(await runGap(token));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const removeResume = async (resumeId: string) => {
    setBusy(true);
    setError("");
    try {
      await deleteResume(token, resumeId);
      const list = await getResumes(token);
      setResumes(list);
      const active = list.find((item) => item.active);
      setEvidence(active ? await getEvidence(token, active.resume_id) : []);
      setGap(null);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };
  const filteredEvidence =
    evidenceFilter === "ALL"
      ? evidence
      : evidence.filter((item) => item.verification_status === evidenceFilter);
  const confirmedCount = evidence.filter(
    (item) => item.verification_status === "CONFIRMED",
  ).length;
  const extractedCount = evidence.filter(
    (item) => item.verification_status === "EXTRACTED",
  ).length;
  const rejectedCount = evidence.filter(
    (item) => item.verification_status === "REJECTED",
  ).length;
  const gapSupported =
    gap?.items.filter((item) => item.status === "SUPPORTED").length ?? 0;
  const gapPartial =
    gap?.items.filter((item) => item.status === "PARTIALLY_SUPPORTED").length ??
    0;
  const gapUnverified =
    gap?.items.filter((item) => item.status === "UNVERIFIED").length ?? 0;
  const gapTotal = gap?.items.length ?? 0;

  return (
    <>
      <div inert={interviewOpen || historyOpen}>
        <StudentDashboard
          profile={profile}
          roles={roles}
          resumes={resumes}
          evidence={evidence}
          loading={loading}
          evidenceReady={evidenceReady}
          resumeReady={resumeReady}
          knowledgeAvailable={knowledgeAvailable}
          error={error}
          view={dashboardView}
          onViewChange={(next) => {
            setDashboardView(next);
            pushHash(next === "home" ? "#dashboard" : `#${next}`);
          }}
          onSignOut={signOut}
          onOpenInterviewHistory={() => {
            setHistoryOpen(true);
            pushHash("#history");
          }}
          onOpenInterview={() => {
            setSinglePractice(false);
            setInterviewOpen(true);
            pushHash("#interview");
          }}
        >
          <section className="student-panel" aria-labelledby="student-title">
            <div className="student-heading profile-overview">
              <div>
                <h2 id="student-title">
                  {profile?.display_name ?? "Your workspace"}
                </h2>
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
              Your evidence stays private. Review extracted mentions before
              confirming them.
            </p>
            {error && (
              <p className="dash-alert" role="alert">
                {error}
              </p>
            )}
            <Tabs<ProfileTab>
              label="Profile sections"
              value={profileTab}
              onChange={setProfileTab}
              items={[
                { id: "resume", label: "Resume" },
                {
                  id: "skills",
                  label: extractedCount
                    ? `Skills (${extractedCount} to review)`
                    : "Skills",
                },
                { id: "fit", label: "Role fit" },
              ]}
            >
              {profileTab === "resume" && (
                <section
                  className="profile-card"
                  aria-labelledby="resume-card-title"
                >
                  <div className="profile-card-icon" aria-hidden="true">
                    <DocumentIcon size={18} />
                  </div>
                  <h3 id="resume-card-title">Your resume</h3>
                  <p>
                    Bring your experience into your workspace and review the
                    evidence we find.
                  </p>
                  <form onSubmit={upload} className="upload-row">
                    <label>
                      PDF or DOCX resume
                      <input
                        name="resume"
                        type="file"
                        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                        required
                      />
                    </label>
                    <Button type="submit" disabled={busy}>
                      Upload and process
                    </Button>
                  </form>
                  {resumes.length > 0 && (
                    <>
                      <p className="version-note">
                        Active resume version:{" "}
                        {resumes.find((item) => item.active)?.version ?? "none"}{" "}
                        · {resumes.length} preserved version(s)
                      </p>
                      <ul className="resume-version-list">
                        {resumes.map((item) => (
                          <li key={item.resume_id}>
                            <div>
                              <strong>{item.original_filename}</strong>
                              <small>
                                v{item.version} ·{" "}
                                {item.active ? "Active" : "Archived"}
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
              )}
              {profileTab === "fit" && (
                <section
                  className="profile-card profile-role-card"
                  aria-labelledby="role-card-title"
                >
                  <div className="profile-card-icon" aria-hidden="true">
                    <CompassIcon size={18} />
                  </div>
                  <h3 id="role-card-title">Your target role</h3>
                  <p>
                    Pick a target role and compare its requirements with your
                    evidence.
                  </p>
                  <div className="target-row">
                    <label>
                      Target role
                      <select
                        value={profile?.target_role_id ?? ""}
                        onChange={(event) => selectRole(event.target.value)}
                      >
                        <option value="">Select a role…</option>
                        {roles.map((role) => (
                          <option key={role.id} value={role.id}>
                            {role.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button
                      disabled={busy || !profile?.target_role_id}
                      onClick={analyze}
                    >
                      Compare with my skills
                    </Button>
                  </div>
                  <RoleInterests
                    key={profile.version}
                    token={token}
                    profile={profile}
                    roles={roles}
                    onUpdated={(value) => {
                      setProfile(value);
                      setGap(null);
                    }}
                  />
                </section>
              )}
              {profileTab === "skills" && evidence.length > 0 && (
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
                          ["EXTRACTED", `Pending (${extractedCount})`],
                          ["CONFIRMED", `Confirmed (${confirmedCount})`],
                          ["REJECTED", `Rejected (${rejectedCount})`],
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
              )}
              {profileTab === "skills" &&
                evidenceReady &&
                evidence.length === 0 && (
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
                )}
              {profileTab === "fit" && gap && (
                <div className="gap-results">
                  <div className="gap-header">
                    <div>
                      <h3>How your skills match this role</h3>
                      <p>
                        Based only on resume evidence. A missing skill means we
                        have not seen evidence of it, not that you lack it.
                      </p>
                    </div>
                    {gapTotal > 0 && (
                      <div className="gap-summary-pills">
                        <span className="pill-supported">
                          {gapSupported} Supported
                        </span>
                        <span className="pill-partial">
                          {gapPartial} Partial
                        </span>
                        <span className="pill-unverified">
                          {gapUnverified} Unverified
                        </span>
                      </div>
                    )}
                  </div>
                  {gapTotal > 0 && (
                    <div className="gap-coverage-bar" aria-hidden="true">
                      <span
                        className="bar-supported"
                        style={{ width: `${(gapSupported / gapTotal) * 100}%` }}
                      />
                      <span
                        className="bar-partial"
                        style={{ width: `${(gapPartial / gapTotal) * 100}%` }}
                      />
                    </div>
                  )}
                  <ul>
                    {gap.items.map((item) => (
                      <li key={item.skill_id}>
                        <strong>{item.skill_name}</strong>
                        <span>{statusLabel(item.importance)}</span>
                        <b className={item.status.toLowerCase()}>
                          {statusLabel(item.status)}
                        </b>
                        <small>
                          {item.status === "UNVERIFIED"
                            ? "CareerPilot does not currently have direct evidence for this skill."
                            : item.status === "SUPPORTED"
                              ? "Supported by confirmed direct evidence."
                              : "Direct evidence exists but is not confirmed."}
                        </small>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Tabs>
          </section>
        </StudentDashboard>
      </div>
      {resumeToDelete && (
        <ConfirmDialog
          title="Delete this resume?"
          description={`${resumeToDelete.original_filename} (version ${resumeToDelete.version}) and the skills found in it will be removed. This cannot be undone.`}
          confirmLabel="Delete resume"
          onCancel={() => setResumeToDelete(null)}
          onConfirm={() => {
            const id = resumeToDelete.resume_id;
            setResumeToDelete(null);
            void removeResume(id);
          }}
        />
      )}
      {interviewOpen &&
        (singlePractice ? (
          <InterviewPractice
            token={token}
            onClose={() => {
              setInterviewOpen(false);
              pushHash(
                dashboardView === "home" ? "#dashboard" : `#${dashboardView}`,
              );
            }}
          />
        ) : (
          <StructuredInterview
            token={token}
            displayName={profile?.display_name}
            onClose={() => {
              setInterviewOpen(false);
              pushHash(
                dashboardView === "home" ? "#dashboard" : `#${dashboardView}`,
              );
            }}
            onSinglePractice={() => setSinglePractice(true)}
          />
        ))}
      {historyOpen && (
        <InterviewHistory
          token={token}
          onClose={() => {
            setHistoryOpen(false);
            pushHash(
              dashboardView === "home" ? "#dashboard" : `#${dashboardView}`,
            );
          }}
        />
      )}
    </>
  );
}
