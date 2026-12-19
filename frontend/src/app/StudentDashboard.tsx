import { useState, type ReactNode } from "react";
import type { Entity } from "../api/knowledge";
import type { Evidence, Profile, Resume } from "../api/student";
import { KnowledgeExplorer } from "./KnowledgeExplorer";
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  CompassIcon,
  DashboardIcon,
  DocumentIcon,
  HistoryIcon,
  MicIcon,
  SparkleIcon,
  UserIcon,
} from "./ui/Icons";
import "./student-dashboard.css";

export type DashboardView = "home" | "profile" | "knowledge";
type Props = {
  profile: Profile | null;
  roles: Entity[];
  resumes: Resume[];
  evidence: Evidence[];
  loading: boolean;
  evidenceReady: boolean;
  resumeReady: boolean;
  knowledgeAvailable: boolean;
  error: string;
  view?: DashboardView;
  onViewChange?: (view: DashboardView) => void;
  onSignOut: () => void;
  onOpenInterview: () => void;
  onOpenInterviewHistory: () => void;
  children: ReactNode;
};

export function StudentDashboard({
  profile,
  roles,
  resumes,
  evidence,
  loading,
  evidenceReady,
  resumeReady,
  knowledgeAvailable,
  error,
  view: controlledView,
  onViewChange,
  onSignOut,
  onOpenInterview,
  onOpenInterviewHistory,
  children,
}: Props) {
  const [internalView, setInternalView] = useState<DashboardView>("home");
  const view = controlledView ?? internalView;
  const setView = (next: DashboardView) => {
    setInternalView(next);
    onViewChange?.(next);
  };
  const activeResume = resumes.find((item) => item.active);
  const confirmed = evidence.filter(
    (item) => item.verification_status === "CONFIRMED",
  ).length;
  const awaiting = evidence.filter(
    (item) => item.verification_status === "EXTRACTED",
  ).length;
  const totalReviewable = confirmed + awaiting;
  const confirmedPercent = totalReviewable
    ? Math.round((confirmed / totalReviewable) * 100)
    : 0;
  const role = roles.find((item) => item.id === profile?.target_role_id);
  const roleLabel = !profile
    ? "Profile unavailable"
    : profile.target_role_id
      ? (role?.name ?? "Selected role")
      : "No target role selected";
  const name = profile?.display_name ?? "your workspace";

  return (
    <div className="student-dashboard">
      <aside className="dash-nav" aria-label="Student navigation">
        <div className="dash-brand">
          <span aria-hidden="true">
            <SparkleIcon size={20} />
          </span>{" "}
          CareerPilot
        </div>
        <div className="dash-nav-label">YOUR CAREER SPACE</div>
        <nav>
          <button
            className={view === "home" ? "selected" : ""}
            onClick={() => setView("home")}
          >
            <span aria-hidden="true">
              <DashboardIcon size={17} />
            </span>{" "}
            Dashboard
          </button>
          <button
            className={view === "knowledge" ? "selected" : ""}
            onClick={() => setView("knowledge")}
          >
            <span aria-hidden="true">
              <CompassIcon size={17} />
            </span>{" "}
            Career knowledge
          </button>
          <button onClick={onOpenInterview}>
            <span aria-hidden="true">
              <MicIcon size={17} />
            </span>{" "}
            Practice interviews
          </button>
          <button onClick={onOpenInterviewHistory}>
            <span aria-hidden="true">
              <HistoryIcon size={17} />
            </span>{" "}
            Interview history
          </button>
          <button
            className={view === "profile" ? "selected" : ""}
            onClick={() => setView("profile")}
          >
            <span aria-hidden="true">
              <UserIcon size={17} />
            </span>{" "}
            My profile
          </button>
        </nav>
        <div className="dash-nav-goal">
          <span>YOUR DIRECTION</span>
          <strong>{loading ? "Loading profile…" : roleLabel}</strong>
          <button onClick={() => setView("profile")}>
            Update your profile <ArrowUpRightIcon size={13} />
          </button>
        </div>
        <button className="dash-signout" onClick={onSignOut}>
          ↪ &nbsp; Sign out
        </button>
      </aside>
      <div className="dash-content">
        <header className="dash-top">
          <div>
            <span className="dash-mobile-brand">✦ CareerPilot</span>
            <span className="dash-top-greeting">
              {profile ? `Welcome back, ${name}` : "Your career workspace"}
            </span>
          </div>
          <div className="dash-top-right">
            <span>YOUR PRIVATE WORKSPACE</span>
            <div className="dash-avatar" aria-hidden="true">
              {profile?.avatar_data_url ? (
                <img src={profile.avatar_data_url} alt="" />
              ) : (
                profile?.display_name?.trim().charAt(0).toUpperCase() || "✦"
              )}
            </div>
            <button className="dash-mobile-signout" onClick={onSignOut}>
              Sign out
            </button>
          </div>
        </header>
        <div className="dash-mobile-nav">
          <button onClick={() => setView("home")}>Dashboard</button>
          <button onClick={() => setView("knowledge")}>Career knowledge</button>
          <button onClick={onOpenInterview}>Interviews</button>
          <button onClick={onOpenInterviewHistory}>Interview history</button>
          <button onClick={() => setView("profile")}>Profile</button>
        </div>
        {view === "home" ? (
          <main className="dash-main">
            <section className="dash-hero">
              <div className="dash-hero-content">
                <p className="dash-overline">
                  YOUR FUTURE, IN MOTION <span>✳</span>
                </p>
                <h1>
                  Your next opportunity
                  <br />
                  starts <em>here.</em>
                </h1>
                <p>
                  Build your skills, practice with purpose, and move toward the
                  career you want.
                </p>
                <div className="dash-hero-actions">
                  <button className="dash-primary" onClick={onOpenInterview}>
                    ▶ &nbsp; Start a mock interview <span>↗</span>
                  </button>
                  <button
                    className="dash-secondary"
                    onClick={() => setView("profile")}
                  >
                    Explore your profile <span>→</span>
                  </button>
                </div>
              </div>
              <div className="dash-hero-caption">
                A LITTLE PROGRESS, EVERY DAY <span>↗</span>
              </div>
            </section>
            {error && (
              <p className="dash-alert" role="alert">
                {error}
              </p>
            )}
            {!knowledgeAvailable && (
              <p className="dash-alert" role="status">
                Career knowledge is unavailable right now. Your profile and
                interview practice are still available.
              </p>
            )}
            <div className="dash-section-title">
              <div>
                <p>YOUR SPACE TO GROW</p>
                <h2>Make your next move.</h2>
              </div>
              <span>YOUR CAREER, YOUR PACE &nbsp; ✦</span>
            </div>
            <div className="dash-cards">
              <article className="dash-card dash-direction">
                <div className="dash-card-head">
                  <div className="dash-icon dash-icon-violet">
                    <CompassIcon size={18} />
                  </div>
                  <span>01 / DIRECTION</span>
                </div>
                <h3>Your career direction</h3>
                <p>Give your preparation a focus with a target role.</p>
                <div className="dash-role">
                  <small>TARGET ROLE</small>
                  <strong>{loading ? "Loading…" : roleLabel}</strong>
                </div>
                <button
                  className="dash-link"
                  onClick={() => setView("profile")}
                >
                  {profile?.target_role_id
                    ? "View your profile"
                    : "Choose a target role"}{" "}
                  <span>
                    <ArrowUpRightIcon size={14} />
                  </span>
                </button>
              </article>
              <article className="dash-card dash-practice">
                <div className="dash-card-head">
                  <div className="dash-icon dash-icon-mint">
                    <MicIcon size={18} />
                  </div>
                  <span>02 / PRACTICE</span>
                </div>
                <h3>Practice out loud.</h3>
                <p>
                  Build confidence in a voice interview with follow-up
                  questions.
                </p>
                <div className="dash-practice-note">
                  <span className="dash-mini-orb" aria-hidden="true" />
                  <div>
                    <strong>Interview studio</strong>
                    <small>Live voice orb · Real-time transcript</small>
                  </div>
                  <div className="dash-mini-bars" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                </div>
                <button className="dash-card-primary" onClick={onOpenInterview}>
                  Open interview studio{" "}
                  <span>
                    <ArrowRightIcon size={15} />
                  </span>
                </button>
              </article>
              <article className="dash-card dash-evidence">
                <div className="dash-card-head">
                  <div className="dash-icon dash-icon-peach">
                    <DocumentIcon size={18} />
                  </div>
                  <span>03 / EVIDENCE</span>
                </div>
                <h3>Your skill evidence</h3>
                <p>Review the experience and skills from your resume.</p>
                <div className="dash-evidence-stats">
                  <div>
                    <strong>
                      {loading || !evidenceReady ? "—" : confirmed}
                    </strong>
                    <small>Confirmed items</small>
                  </div>
                  <div>
                    <strong>
                      {loading || !evidenceReady ? "—" : awaiting}
                    </strong>
                    <small>To review</small>
                  </div>
                </div>
                {evidenceReady && totalReviewable > 0 && (
                  <div
                    className="dash-evidence-bar"
                    aria-label={`${confirmedPercent}% confirmed`}
                  >
                    <span style={{ width: `${confirmedPercent}%` }} />
                  </div>
                )}
                <button
                  className="dash-link"
                  onClick={() => setView("profile")}
                >
                  Review evidence{" "}
                  <span>
                    <ArrowUpRightIcon size={14} />
                  </span>
                </button>
              </article>
            </div>
            <section className="dash-steps">
              <div className="dash-steps-heading">
                <div>
                  <p>THE WAY FORWARD</p>
                  <h2>Small steps, meaningful progress.</h2>
                </div>
                <button onClick={() => setView("profile")}>
                  Manage profile ↗
                </button>
              </div>
              <div className="dash-step-list">
                <button onClick={() => setView("profile")}>
                  <span className={profile?.target_role_id ? "done" : ""}>
                    {profile?.target_role_id ? "✓" : "01"}
                  </span>
                  <div>
                    <strong>Choose a direction</strong>
                    <small>{loading ? "Loading…" : roleLabel}</small>
                  </div>
                  <b>↗</b>
                </button>
                <button onClick={() => setView("profile")}>
                  <span className={activeResume ? "done" : ""}>
                    {activeResume ? "✓" : "02"}
                  </span>
                  <div>
                    <strong>Add your experience</strong>
                    <small>
                      {loading
                        ? "Loading…"
                        : !resumeReady
                          ? "Resume status unavailable"
                          : activeResume
                            ? "Resume added"
                            : "Upload a resume"}
                    </small>
                  </div>
                  <b>↗</b>
                </button>
                <button onClick={onOpenInterview}>
                  <span>03</span>
                  <div>
                    <strong>Practice an interview</strong>
                    <small>Explore the voice interview studio</small>
                  </div>
                  <b>↗</b>
                </button>
              </div>
            </section>
            <div className="dash-bottom">
              <span>✦ &nbsp; Progress is personal. Keep moving forward.</span>
              <span>CAREERPILOT / YOUR SPACE</span>
            </div>
          </main>
        ) : (
          <main className="dash-inner">
            <button className="dash-back" onClick={() => setView("home")}>
              ← Back to dashboard
            </button>
            <p className="dash-overline">YOUR CAREER SPACE</p>
            <h1>
              {view === "profile"
                ? "Your profile & evidence."
                : "Explore career knowledge."}
            </h1>
            <p className="dash-inner-intro">
              {view === "profile"
                ? "Shape your profile, review your evidence, and explore your target role."
                : "Explore curated roles and the skills connected to them."}
            </p>
            {view === "profile" ? children : <KnowledgeExplorer />}
          </main>
        )}
      </div>
    </div>
  );
}
