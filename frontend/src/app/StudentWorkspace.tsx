import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { ApiError, COOKIE_SESSION, onSessionExpired } from "../api/client";
import { endSession, getProfile } from "../api/student";
import { ErrorBoundary } from "./ErrorBoundary";
import { Onboarding } from "./Onboarding";
import { PracticePlan } from "./PracticePlan";
import { ProfilePage } from "./profile/ProfilePage";
import { SessionExpired } from "./SessionExpired";
import { sessionHint } from "./sessionHint";
import { AuthPage, SignIn } from "./SignIn";
import { StudentDashboard } from "./StudentDashboard";
import { Button } from "./ui/Button";
import { useScreen } from "./useScreen";
import { useStudentRecords } from "./useStudentRecords";

// Recording, scoring and history are large and not needed for the first page.
const StructuredInterview = lazy(async () => ({
  default: (await import("./StructuredInterview")).StructuredInterview,
}));
const InterviewPractice = lazy(async () => ({
  default: (await import("./InterviewPractice")).InterviewPractice,
}));
const InterviewHistory = lazy(async () => ({
  default: (await import("./InterviewHistory")).InterviewHistory,
}));

const RESET_LINK = /^#reset=([\w-]{43})$/;
const resetTokenInAddress = () =>
  RESET_LINK.exec(window.location.hash)?.[1] ?? "";
const clearAddress = () =>
  window.history.replaceState(null, "", window.location.pathname);

type Session = "restoring" | "signed-out" | "signed-in";

export function StudentWorkspace({
  onAuthChange,
}: { onAuthChange?: (signedIn: boolean) => void } = {}) {
  const [resetToken, setResetToken] = useState(resetTokenInAddress);
  const [session, setSession] = useState<Session>(() =>
    !resetToken && sessionHint.exists() ? "restoring" : "signed-out",
  );
  const [notice, setNotice] = useState("");

  const change = useCallback(
    (next: "signed-in" | "signed-out") => {
      sessionHint.set(next === "signed-in");
      setSession(next);
      onAuthChange?.(next === "signed-in");
    },
    [onAuthChange],
  );

  useEffect(() => {
    // The link is a credential, so it must not stay in the address or the history.
    if (resetToken && resetTokenInAddress()) clearAddress();
    const follow = () => {
      const token = resetTokenInAddress();
      if (!token) return;
      clearAddress();
      setResetToken(token);
      setSession("signed-out");
      onAuthChange?.(false);
    };
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [resetToken, onAuthChange]);

  useEffect(() => {
    if (session !== "restoring") return;
    let live = true;
    getProfile(COOKIE_SESSION).then(
      () => {
        if (live) change("signed-in");
      },
      (failure: unknown) => {
        if (!live) return;
        if (failure instanceof ApiError && failure.status === 401)
          change("signed-out");
        else {
          setNotice("We could not restore your session. Please sign in again.");
          setSession("signed-out");
        }
      },
    );
    return () => {
      live = false;
    };
  }, [session, change]);

  if (session === "restoring")
    return (
      <AuthPage>
        <p role="status">Restoring your workspace…</p>
      </AuthPage>
    );
  if (session === "signed-out")
    return (
      <SignIn
        key={resetToken}
        notice={notice}
        resetToken={resetToken}
        onSignedIn={() => {
          setNotice("");
          setResetToken("");
          change("signed-in");
        }}
      />
    );
  return (
    <SignedInWorkspace
      onSignOut={() => {
        endSession().catch(() =>
          setNotice(
            "We could not reach the server to finish signing out. Close this browser if you are on a shared computer.",
          ),
        );
        if (window.location.hash) clearAddress();
        setNotice("");
        change("signed-out");
      }}
    />
  );
}

/** Mounted once per sign-in, so nothing from one account can reach the next. */
function SignedInWorkspace({ onSignOut }: { onSignOut: () => void }) {
  const token = COOKIE_SESSION;
  const records = useStudentRecords(token);
  const { screen, view, open } = useScreen();
  const [singlePractice, setSinglePractice] = useState(false);
  // Numbered, so the interview screen always opens fresh.
  const [practice, setPractice] = useState({ skillId: "", number: 0 });
  const [expired, setExpired] = useState(false);
  const { profile } = records;
  const covered = screen === "interview" || screen === "history";
  const close = () => open(view);
  const startInterview = (skillId = "") => {
    setPractice(({ number }) => ({ skillId, number: number + 1 }));
    setSinglePractice(false);
    open("interview");
  };

  useEffect(() => onSessionExpired(() => setExpired(true)), []);

  const page = !profile ? (
    <AuthPage>
      <div className="auth-form-wrap">
        {records.loading ? (
          <>
            <h2>Preparing your workspace…</h2>
            <p role="status">Loading your profile.</p>
          </>
        ) : (
          <>
            <h2>Your workspace is unavailable.</h2>
            <p role="alert">{records.error}</p>
            <div className="ui-dialog-actions">
              <Button variant="secondary" onClick={onSignOut}>
                Return to sign in
              </Button>
              <Button onClick={records.reload}>Try again</Button>
            </div>
          </>
        )}
      </div>
    </AuthPage>
  ) : !profile.onboarding_completed ? (
    <Onboarding
      token={token}
      profile={profile}
      roles={records.roles}
      knowledgeAvailable={records.rolesAvailable}
      onSignOut={onSignOut}
      onComplete={records.replaceProfile}
      onRetryRoles={records.retryRoles}
      onResume={records.refreshResumes}
    />
  ) : (
    <>
      <div inert={covered}>
        <StudentDashboard
          profile={profile}
          roles={records.roles}
          resumes={records.resumes}
          evidence={records.evidence}
          loading={records.loading}
          evidenceReady={records.evidenceReady}
          resumeReady={records.resumeReady}
          knowledgeAvailable={records.knowledgeAvailable}
          error={records.error}
          view={view}
          onViewChange={open}
          onSignOut={onSignOut}
          onOpenInterviewHistory={() => open("history")}
          onOpenInterview={() => startInterview()}
          practicePlan={
            // Left out while an interview is open, so it loads new results afterwards.
            !covered &&
            profile.target_role_id && (
              <PracticePlan
                key={profile.target_role_id}
                token={token}
                onPractise={startInterview}
              />
            )
          }
        >
          <ProfilePage token={token} profile={profile} records={records} />
        </StudentDashboard>
      </div>
      {covered && (
        <ErrorBoundary>
          <Suspense
            fallback={
              <div className="screen-message">
                <p role="status">Opening…</p>
              </div>
            }
          >
            {screen === "history" ? (
              <InterviewHistory
                token={token}
                onClose={close}
                onPractice={startInterview}
              />
            ) : singlePractice ? (
              <InterviewPractice token={token} onClose={close} />
            ) : (
              <StructuredInterview
                key={practice.number}
                initialSkill={practice.skillId}
                onPractise={startInterview}
                token={token}
                displayName={profile.display_name}
                onClose={close}
                onSinglePractice={() => setSinglePractice(true)}
              />
            )}
          </Suspense>
        </ErrorBoundary>
      )}
    </>
  );

  return (
    <>
      {page}
      {expired && (
        <SessionExpired
          studentId={profile?.student_id}
          onSignOut={onSignOut}
          onSignedIn={() => {
            setExpired(false);
            records.reload();
          }}
        />
      )}
    </>
  );
}
