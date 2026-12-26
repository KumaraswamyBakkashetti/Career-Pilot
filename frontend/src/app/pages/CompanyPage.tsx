import { useEffect, useState, type FormEvent } from "react";
import {
  getCompanyRole,
  getCompanyRoles,
  type CompanyRole,
} from "../../api/knowledge";
import { statusLabel } from "../statusLabel";
import { Button } from "../ui/Button";
import { useCompanyGuide } from "../useCompanyGuide";
import { CompanyGuide } from "./CompanyGuide";
import type { PageProps } from "./PageProps";
import { Card, PageHead, SkillState } from "./parts";

export function CompanyPage({
  token,
  profile,
  coaching,
  company: lastCompany,
  onCompany,
  onOpen,
  onPractise,
}: PageProps) {
  const [name, setName] = useState(lastCompany);
  const { guide, searching, error, search } = useCompanyGuide(
    token,
    lastCompany,
    onCompany,
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() && !searching) void search(name.trim());
  };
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
        intro="See what people report about a company's interviews, then practise its questions."
      />
      <Card title="Prepare for any company">
        {profile.target_role_id ? (
          <>
            {!guide && (
              <p>
                This searches public web pages for interview rounds, DSA topics,
                AI topics and reported questions. Only the company and your
                target role are sent to the search service.
              </p>
            )}
            <form className="pg-find" onSubmit={submit}>
              <label htmlFor="company-name">Company name</label>
              <input
                id="company-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                minLength={2}
                maxLength={80}
                autoComplete="organization"
                required
              />
              <Button type="submit" disabled={Boolean(searching)}>
                Find interview questions
              </Button>
            </form>
            <p role="status">
              {searching &&
                `Searching the web for ${searching}. This can take up to a minute.`}
            </p>
          </>
        ) : (
          <>
            <p>Choose a target role first, so the search fits the job.</p>
            <Button onClick={() => onOpen("profile")}>
              Choose a target role
            </Button>
          </>
        )}
        {error && (
          <p className="pg-alert" role="alert">
            {error}
          </p>
        )}
      </Card>
      {guide && (
        <CompanyGuide
          key={guide.guide_id}
          token={token}
          guide={guide}
          onAgain={
            searching ? undefined : () => void search(guide.company, true)
          }
          onPractise={onPractise}
        />
      )}
      <Card title="Your own questions">
        <p>Do you have questions from a job advert or a friend?</p>
        <Button variant="secondary" onClick={() => onPractise("", "custom")}>
          Practise your own questions
        </Button>
      </Card>
      {failed && (
        <p className="pg-alert" role="alert">
          Company information could not be loaded.
        </p>
      )}
      {!companies && !failed && <p role="status">Loading companies…</p>}
      {!guide &&
        companies?.map(({ role, company, skills }) => (
          <Card key={role.id} title={company.name}>
            {company.synthetic && (
              <p className="pg-alert">
                This company is made up, to show how checked skills for one
                company will look. Use the search above for real companies.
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
