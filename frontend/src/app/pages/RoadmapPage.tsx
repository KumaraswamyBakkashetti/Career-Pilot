import type { PlannedSkill } from "../../api/coaching";
import { reasonFor } from "../planWording";
import { Mountain } from "../scene/Mountain";
import { Button } from "../ui/Button";
import { ArrowUpRightIcon } from "../ui/Icons";
import type { PageProps } from "./PageProps";
import { PageHead, SkillState, WithPlan } from "./parts";

const NOW = 3;
const NEXT = 7;

const answeredWell = (skills: PlannedSkill[]) =>
  skills.filter((skill) => skill.state === "ANSWERED_WELL");
const stillOpen = (skills: PlannedSkill[]) =>
  skills.filter((skill) => skill.state !== "ANSWERED_WELL");

function phases(skills: PlannedSkill[]) {
  const open = stillOpen(skills);
  return [
    {
      title: "Now",
      detail: "Start with these.",
      skills: open.slice(0, NOW),
    },
    {
      title: "Next",
      detail: "Move on to these when the first ones go well.",
      skills: open.slice(NOW, NEXT),
    },
    {
      title: "Later",
      detail: "Less important for your role, or less urgent.",
      skills: open.slice(NEXT),
    },
    {
      title: "Answered well",
      detail: "They come back after two months, so you can refresh them.",
      skills: answeredWell(skills),
    },
  ].filter((phase) => phase.skills.length > 0);
}

export function RoadmapPage(props: PageProps) {
  return (
    <>
      <PageHead
        title="Learning roadmap"
        intro="Ordered by how much your role needs each skill and what your interviews showed. It updates after every scored interview."
      />
      <WithPlan {...props}>
        {(skills) => (
          <div className="pg-climb">
            <div className="pg-view cp-night">
              <Mountain
                done={answeredWell(skills).length / Math.max(skills.length, 1)}
                steps={stillOpen(skills).map((skill) => skill.skill_name)}
                goal={props.roleName}
              />
            </div>
            <ol className="pg-roadmap">
              {phases(skills).map((phase) => (
                <li key={phase.title}>
                  <h2>{phase.title}</h2>
                  <p className="pg-note">{phase.detail}</p>
                  <ul>
                    {phase.skills.map((skill) => (
                      <li key={skill.skill_id} className="pg-card">
                        <div>
                          <h3>{skill.skill_name}</h3>{" "}
                          <SkillState skill={skill} />
                        </div>
                        <p>{reasonFor(skill)}</p>
                        {skill.resources.map((resource) => (
                          <a
                            key={resource.url}
                            href={resource.url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {resource.name} <ArrowUpRightIcon size={13} />
                          </a>
                        ))}
                        <Button
                          variant="secondary"
                          onClick={() => props.onPractise(skill.skill_id)}
                        >
                          Practise {skill.skill_name}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </div>
        )}
      </WithPlan>
    </>
  );
}
