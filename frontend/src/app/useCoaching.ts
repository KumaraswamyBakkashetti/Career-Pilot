import { useEffect, useState } from "react";
import {
  getPracticePlan,
  getProgress,
  getResources,
  setBookmark,
  type LibraryResource,
  type PracticePlan,
  type Progress,
} from "../api/coaching";
import { errorMessage } from "./errorMessage";

/** A failed reload keeps the last value, so a page never goes blank. */
export type Loaded<T> = { value: T | null; failed: boolean };
const LOADING = { value: null, failed: false };

/** The plan, progress and resources that several pages share. */
export function useCoaching(
  token: string,
  roleId: string | null,
  /** Changes whenever something the server uses for these has changed. */
  version: string,
  paused: boolean,
) {
  const [plan, setPlan] = useState<Loaded<PracticePlan>>(LOADING);
  const [progress, setProgress] = useState<Loaded<Progress>>(LOADING);
  const [resources, setResources] =
    useState<Loaded<LibraryResource[]>>(LOADING);
  const [problem, setProblem] = useState("");
  const [reloads, setReloads] = useState(0);
  const reload = () => setReloads((value) => value + 1);

  useEffect(() => {
    if (paused) return;
    let active = true;
    const load = <T>(
      request: Promise<T>,
      set: (change: (old: Loaded<T>) => Loaded<T>) => void,
    ) =>
      request.then(
        (value) => active && set(() => ({ value, failed: false })),
        () => active && set((old) => ({ ...old, failed: true })),
      );
    if (roleId) void load(getPracticePlan(token), setPlan);
    void load(getProgress(token), setProgress);
    void load(getResources(token), setResources);
    return () => {
      active = false;
    };
  }, [token, roleId, version, paused, reloads]);

  return {
    // A plan for another role must not be shown while the new one loads.
    plan: plan.value && plan.value.role_id !== roleId ? LOADING : plan,
    progress,
    resources,
    problem,
    reload,
    save: async (resource: LibraryResource) => {
      try {
        await setBookmark(token, resource.resource_id, !resource.saved);
        setProblem("");
        reload();
      } catch (failure) {
        setProblem(errorMessage(failure));
      }
    },
  };
}

export type Coaching = ReturnType<typeof useCoaching>;
