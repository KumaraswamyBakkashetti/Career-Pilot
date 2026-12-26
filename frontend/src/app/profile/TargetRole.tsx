import type { Profile } from "../../api/student";
import { RoleInterests } from "../RoleInterests";
import { CompassIcon } from "../ui/Icons";
import type { StudentRecords } from "../useStudentRecords";

export function TargetRole({
  token,
  profile,
  records,
}: {
  token: string;
  profile: Profile;
  records: StudentRecords;
}) {
  const { busy, replaceProfile, roles, selectRole } = records;
  return (
    <section
      className="profile-card profile-role-card"
      aria-labelledby="role-card-title"
    >
      <div className="profile-card-icon" aria-hidden="true">
        <CompassIcon size={18} />
      </div>
      <h3 id="role-card-title">Your target role</h3>
      <p>It sets your roadmap, gap analysis and interview questions.</p>
      <div className="target-row">
        <label>
          Target role
          <select
            value={profile.target_role_id ?? ""}
            disabled={busy}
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
      </div>
      <RoleInterests
        key={profile.version}
        token={token}
        profile={profile}
        roles={roles}
        onUpdated={replaceProfile}
      />
    </section>
  );
}
