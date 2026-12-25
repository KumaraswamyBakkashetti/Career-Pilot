import { useState, type FormEvent } from "react";
import { ApiError } from "../../api/client";
import { changePassword } from "../../api/student";
import { errorMessage } from "../errorMessage";
import { Button } from "../ui/Button";
import { ShieldIcon } from "../ui/Icons";
import { PasswordField } from "../ui/PasswordField";

export function AccountPanel({ token }: { token: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      await changePassword(
        token,
        String(data.get("current")),
        String(data.get("new")),
      );
      form.reset();
      setSaved(true);
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.code === "INVALID_CREDENTIALS"
          ? "Your current password is not correct."
          : errorMessage(failure),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="profile-card" aria-labelledby="account-card-title">
      <div className="profile-card-icon" aria-hidden="true">
        <ShieldIcon size={18} />
      </div>
      <h3 id="account-card-title">Change your password</h3>
      <p>You stay signed in here. Every other device is signed out.</p>
      <form className="ui-form" onSubmit={submit}>
        <PasswordField label="Current password" name="current" />
        <PasswordField label="New password" name="new" isNew />
        {error && (
          <p role="alert" className="ui-error">
            {error}
          </p>
        )}
        {saved && (
          <p role="status" className="ui-success">
            Your password was changed.
          </p>
        )}
        <div>
          <Button type="submit" disabled={busy}>
            {busy ? "Please wait…" : "Change password"}
          </Button>
        </div>
      </form>
    </section>
  );
}
