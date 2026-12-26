import { useEffect, useState } from "react";
import {
  getCompanyRole,
  getCompanyRoles,
  type CompanyRole,
} from "../../api/knowledge";
import { statusLabel } from "../statusLabel";
import { Button } from "../ui/Button";
import type { PageProps } from "./PageProps";
import { Card, PageHead, SkillState } from "./parts";

export function CompanyPage({ coaching, onPractise }: PageProps) {
  const [companies, setCompanies] = useState<CompanyRole[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    getCompanyRoles(controller.signal)
      .then(({ items }) =>
        Promise.all(
          items.map((item) => getCompanyRole(item.id, controller.signal)),
        ),
      )
      .then(
        (found) => !controller.signal.aborted && setCompanies(found),
        () => !controller.signal.aborted && setFailed(true),
      );
    return () => controller.abort();
  }, []);
  const planned = new Map(
    coaching.plan.value?.items.map((skill) => [skill.skill_id, skill]),
  );
  return (
    <>
      <PageHead
        title="Company prep"
        intro="Prepare for one company with its own questions and skills."
      />
      <Card title="Prepare for any company">
        <p>
          Copy likely questions from the job advert or the company's website,
          and practise answering them out loud.
        </p>
        <Button onClick={() => onPractise("", "custom")}>
          Practise your own questions
        </Button>
      </Card>
      {failed && (
        <p className="pg-alert" role="alert">
          Company information could not be loaded.
        </p>
      )}
      {!companies && !failed && <p role="status">Loading companies…</p>}
      {companies?.map(({ role, company, skills }) => (
        <Card key={role.id} title={company.name}>
          {company.synthetic && (
            <p className="pg-alert">
              This company is made up, to show how this page works. Real
              companies need checked sources, so none have been added yet.
            </p>
          )}
          <p>{role.name}</p>
          <ul className="pg-rows">
            {skills.map(({ entity, evidence }) => {
              const skill = planned.get(entity.id);
              return (
                <li key={entity.id}>
                  <div>
                    <strong>{entity.name}</strong>{" "}
                    <span className="pg-tag">
                      {statusLabel(evidence.assertion.importance)}
                    </span>{" "}
                    {skill && <SkillState skill={skill} />}
                  </div>
                  {skill && (
                    <Button
                      variant="secondary"
                      onClick={() => onPractise(entity.id)}
                    >
                      Practise {entity.name}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      ))}
    </>
  );
}
