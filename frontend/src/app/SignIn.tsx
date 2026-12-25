import { useState, type FormEvent, type ReactNode } from "react";
import {
  authenticate,
  requestPasswordReset,
  resetPassword,
} from "../api/student";
import { errorMessage } from "./errorMessage";
import { Field } from "./ui/Field";
import { ArrowRightIcon, ShieldIcon, SparkleIcon } from "./ui/Icons";
import { PasswordField } from "./ui/PasswordField";
import "./auth.css";

type Mode = "token" | "register" | "forgot" | "reset";

const COPY: Record<Mode, { title: string; intro: string; submit: string }> = {
  token: {
    title: "Welcome back.",
    intro: "Sign in to pick up where you left off.",
    submit: "Sign in",
  },
  register: {
    title: "Let's get started.",
    intro: "Create your workspace and take the next step, your way.",
    submit: "Create private workspace",
  },
  forgot: {
    title: "Reset your password.",
    intro: "Enter your email and we will send you a link to choose a new one.",
    submit: "Send reset link",
  },
  reset: {
    title: "Choose a new password.",
    intro: "This signs you in here and signs out every other device.",
    submit: "Save and sign in",
  },
};

export function AuthPage({ children }: { children: ReactNode }) {
  return (
    <main className="auth-page">
      <section className="auth-main">{children}</section>
    </main>
  );
}

export function SignIn({
  notice,
  resetToken,
  onSignedIn,
}: {
  notice: string;
  resetToken: string;
  onSignedIn: () => void;
}) {
  const [mode, setMode] = useState<Mode>(resetToken ? "reset" : "token");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");
  const copy = COPY[mode];
  const problem = error || notice;

  const change = (next: Mode) => {
    setError("");
    setSentTo("");
    setMode(next);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name));
    setBusy(true);
    setError("");
    try {
      if (mode === "forgot") {
        await requestPasswordReset(value("email"));
        setSentTo(value("email"));
        return;
      }
      if (mode === "reset") await resetPassword(resetToken, value("password"));
      else
        await authenticate(mode, {
          email: value("email"),
          password: value("password"),
          ...(mode === "register" && { display_name: value("display_name") }),
        });
      onSignedIn();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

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
          <h2 id="student-title">{copy.title}</h2>
          <p className="auth-subtitle">{copy.intro}</p>
          {sentTo ? (
            <p role="status" className="auth-sent">
              If <strong>{sentTo}</strong> has an account, a reset link is on
              its way. Check your spam folder if it does not arrive in a few
              minutes.
            </p>
          ) : (
            <form onSubmit={submit} className="auth-form">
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
              {mode !== "reset" && (
                <Field
                  label="Email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                />
              )}
              {mode !== "forgot" && (
                <PasswordField
                  key={mode}
                  label={mode === "reset" ? "New password" : "Password"}
                  name="password"
                  isNew={mode !== "token"}
                />
              )}
              {problem && (
                <p role="alert" className="auth-error">
                  {problem}
                </p>
              )}
              <button className="auth-submit" disabled={busy}>
                {busy ? "Please wait…" : copy.submit}{" "}
                <span aria-hidden="true">
                  <ArrowRightIcon size={16} />
                </span>
              </button>
            </form>
          )}
          <div className="auth-links">
            {mode === "token" && (
              <>
                <button
                  className="auth-toggle"
                  onClick={() => change("register")}
                >
                  New to CareerPilot? Create an account
                </button>
                <button
                  className="auth-toggle"
                  onClick={() => change("forgot")}
                >
                  Forgot your password?
                </button>
              </>
            )}
            {mode === "reset" && (
              <button className="auth-toggle" onClick={() => change("forgot")}>
                Ask for a new link
              </button>
            )}
            {mode !== "token" && (
              <button className="auth-toggle" onClick={() => change("token")}>
                {mode === "register"
                  ? "Already registered? Sign in"
                  : "Back to sign in"}
              </button>
            )}
          </div>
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
}
