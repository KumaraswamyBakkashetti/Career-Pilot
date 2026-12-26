import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import {
  getCompanyGuide,
  requestCompanyGuide,
  type CompanyGuide,
} from "../api/company";
import { errorMessage } from "./errorMessage";

const POLL_MS = 1500;

const MESSAGES: Record<string, string> = {
  COMPANY_SEARCH_NOT_CONFIGURED:
    "Company search is not set up on this server yet. The person who runs it needs to add a working search key.",
  COMPANY_SEARCH_LIMIT:
    "This server has used all its web searches for now. Companies that were searched before still open.",
  COMPANY_SEARCH_FAILED:
    "The web search did not answer. Try again in a few minutes.",
  TARGET_ROLE_NOT_FOUND: "Choose a target role in My profile first.",
  RATE_LIMITED:
    "You have searched for many new companies today. Try again tomorrow. Companies that were searched before still open.",
  VALIDATION_ERROR: "Enter the company's name, using letters and numbers.",
};
const messageFor = (code: string) =>
  MESSAGES[code] ?? "The search could not be finished. Try again.";

/** Asks for a company's guide and waits until the search is done. */
export function useCompanyGuide(
  token: string,
  company: string,
  onFound: (company: string) => void,
) {
  const [guide, setGuide] = useState<CompanyGuide | null>(null);
  const [searching, setSearching] = useState("");
  const [error, setError] = useState("");
  const latest = useRef(0);
  const cancel = useCallback(() => {
    latest.current++;
  }, []);

  const search = useCallback(
    async (name: string, again = false) => {
      const mine = ++latest.current;
      const current = () => latest.current === mine;
      setSearching(name);
      setError("");
      if (!again) setGuide(null);
      try {
        let found = await requestCompanyGuide(token, name, again);
        while (found.status === "queued") {
          await new Promise((resolve) => setTimeout(resolve, POLL_MS));
          if (!current()) return;
          found = await getCompanyGuide(token, found.guide_id);
        }
        if (!current()) return;
        if (found.status === "ready") {
          setGuide(found);
          onFound(name);
        } else setError(messageFor(found.error ?? ""));
      } catch (problem) {
        if (!current()) return;
        setError(
          problem instanceof ApiError && problem.code in MESSAGES
            ? messageFor(problem.code)
            : errorMessage(problem),
        );
      }
      setSearching("");
    },
    [token, onFound],
  );

  // Coming back from an interview shows the same company again; it is saved by then.
  const returning = useRef(company);
  useEffect(() => {
    if (returning.current) void search(returning.current);
    return cancel;
  }, [search, cancel]);

  return { guide, searching, error, search };
}
