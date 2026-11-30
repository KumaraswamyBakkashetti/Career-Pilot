import { useState } from "react";
import type { Entity } from "../api/knowledge";
import { completeOnboarding, type Profile } from "../api/student";
import { preparePhoto } from "./profilePhoto";

export function RoleInterests({
  token,
  profile,
  roles,
  onUpdated,
}: {
  token: string;
  profile: Profile;
  roles: Entity[];
  onUpdated: (profile: Profile) => void;
}) {
  const initial = profile.interested_role_ids.length
    ? profile.interested_role_ids
    : profile.target_role_id
      ? [profile.target_role_id]
      : [];
  const [selected, setSelected] = useState(initial);
  const [primary, setPrimary] = useState(
    profile.target_role_id ?? initial[0] ?? "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [photo, setPhoto] = useState(profile.avatar_data_url);
  function toggle(id: string) {
    const next = selected.includes(id)
      ? selected.filter((value) => value !== id)
      : [...selected, id];
    setSelected(next);
    if (!next.includes(primary)) setPrimary(next[0] ?? "");
  }
  async function save() {
    if (!selected.length || !primary) return;
    setBusy(true);
    setError("");
    try {
      onUpdated(await completeOnboarding(token, selected, primary, photo));
    } catch {
      setError(
        "Profile changes could not be saved. Check that the selected roles are available.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!roles.length)
    return <p>Role interests are unavailable until career roles are loaded.</p>;
  return (
    <details className="profile-interests">
      <summary>Manage role interests and photo</summary>
      <p>
        Choose one or more interests and select the primary role for interviews
        and gap analysis.
      </p>
      <div className="profile-interest-list">
        {roles.map((role) => (
          <label key={role.id}>
            <input
              type="checkbox"
              checked={selected.includes(role.id)}
              disabled={busy}
              onChange={() => toggle(role.id)}
            />{" "}
            {role.name}
          </label>
        ))}
      </div>
      {selected.length > 0 && (
        <label className="profile-primary">
          Primary role
          <select
            value={primary}
            disabled={busy}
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
      <label className="profile-primary">
        Profile photo (optional)
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            setBusy(true);
            setError("");
            void preparePhoto(file)
              .then(setPhoto)
              .catch(() =>
                setError(
                  "Choose a readable JPEG, PNG, or WebP image under 5 MB.",
                ),
              )
              .finally(() => setBusy(false));
          }}
        />
      </label>
      {photo && (
        <button type="button" disabled={busy} onClick={() => setPhoto(null)}>
          Remove photo
        </button>
      )}
      <button
        type="button"
        disabled={busy || !selected.length}
        onClick={() => void save()}
      >
        Save profile preferences
      </button>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
