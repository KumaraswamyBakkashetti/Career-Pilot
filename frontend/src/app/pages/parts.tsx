import type { ReactNode } from "react";
import type { LibraryResource, PlannedSkill } from "../../api/coaching";
import type { InterviewType } from "../../api/interview";
import { INTERVIEW_TYPES } from "../interviewRounds";
import { STATE_LABELS } from "../planWording";
import { Button } from "../ui/Button";
import {
  ArrowUpRightIcon,
  BookmarkIcon,
  CodeIcon,
  MicIcon,
  PencilIcon,
  PeopleIcon,
  UserIcon,
} from "../ui/Icons";
import type { Coaching, Loaded } from "../useCoaching";
import type { PageProps } from "./PageProps";
import "../practice-plan.css";
import "./pages.css";

export function PageHead({ title, intro }: { title: string; intro: string }) {
  return (
    <header className="pg-head">
      <h1>{title}</h1>
      <p>{intro}</p>
    </header>
  );
}

export function Card({
  title,
  action,
  className = "",
  children,
}: {
  title: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const id = `card-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section className={`pg-card ${className}`.trim()} aria-labelledby={id}>
      <header>
        <h2 id={id}>{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

export function Stat({
  label,
  value,
  note,
}: {
  label: string;
  value: ReactNode;
  note?: string;
}) {
  return (
    <div className="pg-stat">
      <dt>{label}</dt>
      <dd>
        <strong>{value}</strong>
        {note && <small>{note}</small>}
      </dd>
    </div>
  );
}

export function SkillState({ skill }: { skill: PlannedSkill }) {
  return (
    <span className={`plan-state plan-${skill.state.toLowerCase()}`}>
      {STATE_LABELS[skill.state]}
    </span>
  );
}

/** Says why something is not shown yet, or shows it. */
export function WhenLoaded<T>({
  data,
  what,
  onRetry,
  children,
}: {
  data: Loaded<T>;
  what: string;
  onRetry: () => void;
  children: (value: T) => ReactNode;
}) {
  if (data.value) return children(data.value);
  return (
    <div className="pg-empty" role="status">
      {data.failed ? (
        <>
          <p>Your {what} could not be loaded.</p>
          <Button variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        </>
      ) : (
        <p>Loading your {what}…</p>
      )}
    </div>
  );
}

/** Everything based on a plan needs a target role first. */
export function WithPlan({
  profile,
  coaching,
  onOpen,
  children,
}: Pick<PageProps, "profile" | "coaching" | "onOpen"> & {
  children: (skills: PlannedSkill[]) => ReactNode;
}) {
  if (!profile.target_role_id)
    return (
      <div className="pg-empty">
        <p>Choose a target role to see the skills it needs.</p>
        <Button onClick={() => onOpen("profile")}>Choose a target role</Button>
      </div>
    );
  return (
    <WhenLoaded
      data={coaching.plan}
      what="practice plan"
      onRetry={coaching.reload}
    >
      {(plan) => children(plan.items)}
    </WhenLoaded>
  );
}

const TYPE_ICONS: Record<InterviewType, typeof MicIcon> = {
  full: MicIcon,
  technical: CodeIcon,
  behavioral: PeopleIcon,
  hr: UserIcon,
  custom: PencilIcon,
};

export function InterviewTypes({
  types,
  onPractise,
}: {
  types: readonly InterviewType[];
  onPractise: PageProps["onPractise"];
}) {
  return (
    <ul className="pg-types">
      {types.map((type) => {
        const Icon = TYPE_ICONS[type];
        const { title, detail } = INTERVIEW_TYPES[type];
        return (
          <li key={type}>
            <button type="button" onClick={() => onPractise("", type)}>
              <span className={`pg-icon pg-${type}`} aria-hidden="true">
                <Icon size={20} />
              </span>
              <strong>{title}</strong>
              <small>{detail}</small>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function ResourceCard({
  resource,
  reason,
  onSave,
}: {
  resource: LibraryResource;
  reason?: string;
  onSave: Coaching["save"];
}) {
  const saved = resource.saved ? "Saved" : "Save";
  return (
    <li className="pg-resource">
      <small>{reason ?? resource.skills.join(", ")}</small>
      <a href={resource.url} target="_blank" rel="noreferrer">
        {resource.name} <ArrowUpRightIcon size={14} />
      </a>
      <div>
        <span>{new URL(resource.url).hostname.replace(/^www\./, "")}</span>
        <button
          type="button"
          className={resource.saved ? "saved" : ""}
          aria-label={`${saved}: ${resource.name}`}
          onClick={() => void onSave(resource)}
        >
          <BookmarkIcon size={16} /> {saved}
        </button>
      </div>
    </li>
  );
}
