import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { ApiError, COOKIE_SESSION, onSessionExpired } from "../api/client";
import type { InterviewType } from "../api/interview";
import { endSession, getProfile } from "../api/student";
import { ErrorBoundary } from "./ErrorBoundary";
import { dayStreak } from "./insights";
import { moveTo } from "./motion";
import { Onboarding } from "./Onboarding";
import type { Page } from "./pageList";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { CompanyPage } from "./pages/CompanyPage";
import { GapPage, type GapFocus } from "./pages/GapPage";
import { HelpPage } from "./pages/HelpPage";
import { HomePage } from "./pages/HomePage";
import { InterviewsPage } from "./pages/InterviewsPage";
import { LearningPage } from "./pages/LearningPage";
import type { PageProps } from "./pages/PageProps";
import { ProfilePage } from "./pages/ProfilePage";
import { ResumePage } from "./pages/ResumePage";
import { RoadmapPage } from "./pages/RoadmapPage";
import { SettingsPage } from "./pages/SettingsPage";
import { SessionExpired } from "./SessionExpired";
import { sessionHint } from "./sessionHint";
import { WorkspaceShell } from "./shell/WorkspaceShell";
import { AuthPage, SignIn } from "./SignIn";
import { Button } from "./ui/Button";
import { useCoaching } from "./useCoaching";
import { useScreen, type Screen } from "./useScreen";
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
  const [practice, setPractice] = useState<{
    skillId: string;
    type: InterviewType;
    questions: string[];
    number: number;
  }>({ skillId: "", type: "full", questions: [], number: 0 });
  const [company, setCompany] = useState("");
  /** What a search asked the gap analysis to show. */
  const [focus, setFocus] = useState<GapFocus>({});
  const [focusNumber, setFocusNumber] = useState(0);
  const [expired, setExpired] = useState(false);
  const { profile } = records;
  const covered = screen === "interview" || screen === "history";
  const close = () => moveTo(() => open(view));
  const roleName =
    records.roles.find((role) => role.id === profile?.target_role_id)?.name ??
    "";
  const coaching = useCoaching(
    token,
    profile?.target_role_id ?? null,
    records.evidence
      .map((item) => item.evidence_id + item.verification_status)
      .concat(records.resumes.map((item) => item.resume_id))
      .join(),
    // An open interview can change all of it, so load it again afterwards.
    covered || records.loading || !profile?.onboarding_completed,
  );
  const go = (next: Screen) =>
    moveTo(() => {
      setFocus({});
      open(next);
    });
  const startInterview = (
    skillId = "",
    type: InterviewType = skillId ? "technical" : "full",
    questions: string[] = [],
  ) =>
    moveTo(() => {
      setPractice(({ number }) => ({
        skillId,
        type,
        questions,
        number: number + 1,
      }));
      setSinglePractice(false);
      open("interview");
    });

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
        <WorkspaceShell
          token={token}
          profile={profile}
          roleName={roleName}
          page={view}
          onOpen={go}
          streak={dayStreak(
            coaching.progress.value?.interviews.map((item) => item.held_at) ??
              [],
          )}
          onFind={(result) =>
            moveTo(() => {
              setFocus(
                result.kind === "Role"
                  ? { roleId: result.id }
                  : { skill: result.name },
              );
              setFocusNumber((value) => value + 1);
              open("gap");
            })
          }
          onSignOut={onSignOut}
        >
          <WorkspacePage
            key={`${view}${focusNumber}`}
            view={view}
            focus={focus}
            token={token}
            profile={profile}
            records={records}
            coaching={coaching}
            roleName={roleName}
            onOpen={go}
            onPractise={startInterview}
            company={company}
            onCompany={setCompany}
          />
        </WorkspaceShell>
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
                initialType={practice.type}
                initialQuestions={practice.questions}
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

function WorkspacePage({
  view,
  focus,
  ...props
}: PageProps & { view: Page; focus: GapFocus }) {
  switch (view) {
    case "home":
      return <HomePage {...props} />;
    case "profile":
      return <ProfilePage {...props} />;
    case "resume":
      return <ResumePage {...props} />;
    case "gap":
      return <GapPage {...props} focus={focus} />;
    case "roadmap":
      return <RoadmapPage {...props} />;
    case "interviews":
      return <InterviewsPage {...props} />;
    case "company":
      return <CompanyPage {...props} />;
    case "learning":
      return <LearningPage {...props} />;
    case "analytics":
      return <AnalyticsPage {...props} />;
    case "settings":
      return <SettingsPage {...props} />;
    case "help":
      return <HelpPage />;
  }
}
