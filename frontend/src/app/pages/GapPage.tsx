import { useState } from "react";
import { KnowledgeExplorer } from "../KnowledgeExplorer";
import { reasonFor } from "../planWording";
import { statusLabel } from "../statusLabel";
import { Button } from "../ui/Button";
import { Tabs } from "../ui/Tabs";
import type { PageProps } from "./PageProps";
import { Card, PageHead, SkillState, WithPlan } from "./parts";
import { SkillGap } from "./SkillGap";
import { SkillSpace } from "./SkillSpace";

const FILTERS = [
  ["ALL", "All"],
  ["SUPPORTED", "Confirmed"],
  ["PARTIALLY_SUPPORTED", "Mentioned"],
  ["UNVERIFIED", "Not seen yet"],
] as const;
/** What the page should start with after a search. */
export type GapFocus = { skill?: string; roleId?: string };

export function GapPage({ focus, ...props }: PageProps & { focus: GapFocus }) {
  const [tab, setTab] = useState<"skills" | "roles">(
    focus.roleId ? "roles" : "skills",
  );
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("ALL");
  const [query, setQuery] = useState(focus.skill ?? "");
  return (
    <>
      <PageHead
        title="Gap analysis"
        intro="The skills your target role needs, next to what your resume and interviews show."
      />
      <Tabs
        label="Gap analysis sections"
        value={tab}
        onChange={setTab}
        items={[
          { id: "skills", label: "Your skills" },
          { id: "roles", label: "Explore roles" },
        ]}
      >
        {tab === "roles" ? (
          <KnowledgeExplorer initialRole={focus.roleId} />
        ) : (
          <WithPlan {...props}>
            {(skills) => {
              const shown = skills.filter(
                (skill) =>
                  (filter === "ALL" || skill.resume_status === filter) &&
                  skill.skill_name
                    .toLowerCase()
                    .includes(query.trim().toLowerCase()),
              );
              return (
                <>
                  <SkillSpace skills={skills} onPractise={props.onPractise} />
                  <div className="pg-grid pg-side">
                    <Card title="Overview">
                      <SkillGap skills={skills} />
                    </Card>
                    <Card title="Skills for your role">
                      <div className="pg-filters">
                        <input
                          type="search"
                          aria-label="Find a skill"
                          placeholder="Find a skill…"
                          value={query}
                          onChange={(event) => setQuery(event.target.value)}
                        />
                        <div
                          role="group"
                          aria-label="Filter by resume evidence"
                        >
                          {FILTERS.map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              aria-pressed={filter === key}
                              onClick={() => setFilter(key)}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {shown.length === 0 && (
                        <p className="pg-note" role="status">
                          None of your role's skills match.
                        </p>
                      )}
                      <ul className="pg-rows">
                        {shown.map((skill) => (
                          <li key={skill.skill_id}>
                            <div>
                              <strong>{skill.skill_name}</strong>{" "}
                              <span className="pg-tag">
                                {statusLabel(skill.importance)}
                              </span>{" "}
                              <SkillState skill={skill} />
                              <p>{reasonFor(skill)}</p>
                            </div>
                            <Button
                              variant="secondary"
                              onClick={() => props.onPractise(skill.skill_id)}
                            >
                              Practise {skill.skill_name}
                            </Button>
                          </li>
                        ))}
                      </ul>
                    </Card>
                  </div>
                </>
              );
            }}
          </WithPlan>
        )}
      </Tabs>
    </>
  );
}
