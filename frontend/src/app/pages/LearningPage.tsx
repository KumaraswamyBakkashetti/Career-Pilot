import { useState } from "react";
import { recommended } from "../insights";
import type { PageProps } from "./PageProps";
import { PageHead, ResourceCard, WhenLoaded } from "./parts";

const VIEWS = ["All", "For your next skills", "Saved"] as const;

export function LearningPage({ coaching }: PageProps) {
  const [view, setView] = useState<(typeof VIEWS)[number]>("All");
  const [query, setQuery] = useState("");
  return (
    <>
      <PageHead
        title="Learning hub"
        intro="Official guides and documentation for the skills in CareerPilot. They open on the publisher's own site."
      />
      {coaching.problem && (
        <p className="pg-alert" role="alert">
          {coaching.problem}
        </p>
      )}
      <WhenLoaded
        data={coaching.resources}
        what="learning resources"
        onRetry={coaching.reload}
      >
        {(resources) => {
          const reasons = new Map(
            recommended(coaching.plan.value?.items ?? [], resources).map(
              ({ resource, skill }) => [resource.resource_id, skill],
            ),
          );
          const words = query.trim().toLowerCase();
          const shown = resources.filter(
            (item) =>
              (view !== "Saved" || item.saved) &&
              (view !== "For your next skills" ||
                reasons.has(item.resource_id)) &&
              [item.name, ...item.skills].some((text) =>
                text.toLowerCase().includes(words),
              ),
          );
          return (
            <>
              <div className="pg-filters">
                <input
                  type="search"
                  aria-label="Find a resource"
                  placeholder="Find a resource or skill…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
                <div role="group" aria-label="Filter resources">
                  {VIEWS.map((name) => (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={view === name}
                      onClick={() => setView(name)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
              {shown.length === 0 && (
                <p className="pg-empty" role="status">
                  {view === "Saved" && !words
                    ? "You have not saved a resource yet."
                    : "No resource matches."}
                </p>
              )}
              <ul className="pg-resources">
                {shown.map((item) => (
                  <ResourceCard
                    key={item.resource_id}
                    resource={item}
                    onSave={coaching.save}
                  />
                ))}
              </ul>
            </>
          );
        }}
      </WhenLoaded>
    </>
  );
}
