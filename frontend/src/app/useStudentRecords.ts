import { useEffect, useState } from "react";
import { getRoles, getSkills, type Entity } from "../api/knowledge";
import {
  decideEvidence,
  deleteResume,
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
import { errorMessage } from "./errorMessage";

/** Everything the workspace knows about one signed-in student, and the ways to change it. */
export function useStudentRecords(token: string) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [roles, setRoles] = useState<Entity[]>([]);
  const [skills, setSkills] = useState<Entity[]>([]);
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [gap, setGap] = useState<GapRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [evidenceReady, setEvidenceReady] = useState(false);
  const [resumeReady, setResumeReady] = useState(false);
  const [rolesAvailable, setRolesAvailable] = useState(true);
  const [skillsAvailable, setSkillsAvailable] = useState(true);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      const [student, rolePage, skillPage, resumeList] =
        await Promise.allSettled([
          getProfile(token),
          getRoles(controller.signal),
          getSkills(controller.signal),
          getResumes(token),
        ]);
      if (controller.signal.aborted) return;
      let problem = "";
      if (student.status === "fulfilled") setProfile(student.value);
      else problem = "Your profile could not be loaded. Please try again.";
      if (rolePage.status === "fulfilled") setRoles(rolePage.value.items);
      setRolesAvailable(rolePage.status === "fulfilled");
      if (skillPage.status === "fulfilled") setSkills(skillPage.value.items);
      setSkillsAvailable(skillPage.status === "fulfilled");
      if (resumeList.status === "fulfilled") {
        setResumes(resumeList.value);
        setResumeReady(true);
      } else problem ||= "Your resumes could not be loaded.";
      setError(problem);
      setLoading(false);
      if (resumeList.status !== "fulfilled") return;
      const active = resumeList.value.find((item) => item.active);
      try {
        const items = active ? await getEvidence(token, active.resume_id) : [];
        if (controller.signal.aborted) return;
        setEvidence(items);
        setEvidenceReady(true);
      } catch {
        if (!controller.signal.aborted)
          setError("Evidence could not be loaded.");
      }
    };
    void load();
    return () => controller.abort();
  }, [token, reloads]);

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const refreshResumes = async () => {
    const list = await getResumes(token);
    setResumes(list);
    setResumeReady(true);
    const active = list.find((item) => item.active);
    setEvidence(active ? await getEvidence(token, active.resume_id) : []);
    setEvidenceReady(true);
    setGap(null);
  };

  return {
    profile,
    roles,
    skills,
    resumes,
    evidence,
    gap,
    busy,
    error,
    loading,
    evidenceReady,
    resumeReady,
    rolesAvailable,
    knowledgeAvailable: rolesAvailable && skillsAvailable,
    reload: () => setReloads((value) => value + 1),
    replaceProfile: (value: Profile) => {
      setProfile(value);
      setGap(null);
    },
    refreshResumes: () => act(refreshResumes),
    upload: (file: File) =>
      act(async () => {
        await uploadResume(token, file);
        await refreshResumes();
      }),
    removeResume: (resumeId: string) =>
      act(async () => {
        await deleteResume(token, resumeId);
        await refreshResumes();
      }),
    decide: (
      item: Evidence,
      action: "CONFIRM" | "REJECT",
      corrected?: string,
    ) =>
      act(async () => {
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
      }),
    selectRole: (roleId: string) =>
      act(async () => {
        setProfile(await updateProfile(token, { target_role_id: roleId }));
        setGap(null);
      }),
    analyze: () => act(async () => setGap(await runGap(token))),
    retryRoles: async () => {
      try {
        setRoles((await getRoles()).items);
        setRolesAvailable(true);
      } catch {
        setRolesAvailable(false);
      }
    },
  };
}

export type StudentRecords = ReturnType<typeof useStudentRecords>;
