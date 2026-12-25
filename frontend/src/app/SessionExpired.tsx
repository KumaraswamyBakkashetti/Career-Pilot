import { useEffect, useRef, useState, type FormEvent } from "react";
import { COOKIE_SESSION } from "../api/client";
import { authenticate, getProfile } from "../api/student";
import { errorMessage } from "./errorMessage";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";
import { PasswordField } from "./ui/PasswordField";

/** Signs in again on top of the page, so an interview in progress is not lost. */
export function SessionExpired({
  studentId,
  onSignedIn,
  onSignOut,
}: {
  studentId: string | undefined;
  onSignedIn: () => void;
  onSignOut: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current;
    if (!element || element.open) return;
    if (typeof element.showModal === "function") element.showModal();
    else element.setAttribute("open", "");
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await authenticate("token", {
        email: String(data.get("email")),
        password: String(data.get("password")),
      });
      const profile = await getProfile(COOKIE_SESSION);
      // The page still shows the first person's data, so someone else needs a fresh one.
      if (studentId && profile.student_id !== studentId)
        window.location.reload();
      else onSignedIn();
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="ui-dialog"
      aria-labelledby="expired-title"
      aria-describedby="expired-description"
      onCancel={(event) => event.preventDefault()}
    >
      <h2 id="expired-title">Sign in to continue</h2>
      <p id="expired-description">
        Your session ended. This page stays as it is while you sign in.
      </p>
      <form className="ui-form" onSubmit={submit}>
        <Field
          label="Email"
          name="email"
          type="email"
          required
          autoComplete="email"
        />
        <PasswordField label="Password" name="password" />
        {error && (
          <p role="alert" className="ui-error">
            {error}
          </p>
        )}
        <div className="ui-dialog-actions">
          <Button variant="secondary" onClick={onSignOut}>
            Leave this page
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Please wait…" : "Sign in"}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
