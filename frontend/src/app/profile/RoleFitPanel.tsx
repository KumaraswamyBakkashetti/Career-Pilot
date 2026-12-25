import type { GapRun, Profile } from "../../api/student";
import { RoleInterests } from "../RoleInterests";
import { statusLabel } from "../statusLabel";
import { Button } from "../ui/Button";
import { CompassIcon } from "../ui/Icons";
import type { StudentRecords } from "../useStudentRecords";

export function RoleFitPanel({
  token,
  profile,
  records,
}: {
  token: string;
  profile: Profile;
  records: StudentRecords;
}) {
  const { analyze, busy, gap, replaceProfile, roles, selectRole } = records;
  return (
    <>
      <section
        className="profile-card profile-role-card"
        aria-labelledby="role-card-title"
      >
        <div className="profile-card-icon" aria-hidden="true">
          <CompassIcon size={18} />
        </div>
        <h3 id="role-card-title">Your target role</h3>
        <p>
          Pick a target role and compare its requirements with your evidence.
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
          <Button disabled={busy || !profile?.target_role_id} onClick={analyze}>
            Compare with my skills
          </Button>
        </div>
        <RoleInterests
          key={profile.version}
          token={token}
          profile={profile}
          roles={roles}
          onUpdated={replaceProfile}
        />
      </section>
      {gap && <GapResults gap={gap} />}
    </>
  );
}

function GapResults({ gap }: { gap: GapRun }) {
  const count = (status: string) =>
    gap.items.filter((item) => item.status === status).length;
  const gapSupported = count("SUPPORTED");
  const gapPartial = count("PARTIALLY_SUPPORTED");
  const gapUnverified = count("UNVERIFIED");
  const gapTotal = gap.items.length;
  return (
    <div className="gap-results">
      <div className="gap-header">
        <div>
          <h3>How your skills match this role</h3>
          <p>
            Based only on resume evidence. A missing skill means we have not
            seen evidence of it, not that you lack it.
          </p>
        </div>
        {gapTotal > 0 && (
          <div className="gap-summary-pills">
            <span className="pill-supported">{gapSupported} Supported</span>
            <span className="pill-partial">{gapPartial} Partial</span>
            <span className="pill-unverified">{gapUnverified} Unverified</span>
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
  );
}
