import {
  activityText,
  changeSinceLast,
  dayStreak,
  greeting,
  recommended,
  scoredInterviews,
  timeAgo,
} from "../insights";
import { INTERVIEW_TYPES } from "../interviewRounds";
import { reasonFor } from "../planWording";
import { SkyRibbon } from "../scene/SkyRibbon";
import { Button } from "../ui/Button";
import { ArrowRightIcon, MicIcon } from "../ui/Icons";
import { Ring } from "../ui/Ring";
import { Assistant } from "./Assistant";
import type { PageProps } from "./PageProps";
import {
  Card,
  InterviewTypes,
  ResourceCard,
  SkillState,
  Stat,
  WhenLoaded,
  WithPlan,
} from "./parts";
import { SkillGap } from "./SkillGap";

const NEXT_SKILLS = 3;

export function HomePage(props: PageProps) {
  const { coaching, onOpen, onPractise, profile, records, roleName } = props;
  const skills = coaching.plan.value?.items ?? [];
  const answered = skills.filter(
    (skill) => skill.state === "ANSWERED_WELL",
  ).length;
  const interviews = coaching.progress.value?.interviews ?? [];
  const scored = scoredInterviews(interviews);
  const latest = scored.at(-1);
  const change = changeSinceLast(scored);
  const open = skills.filter((skill) => skill.state !== "ANSWERED_WELL");
  const today = open[0];
  const suggestions = recommended(skills, coaching.resources.value ?? []);
  const confirmed = records.evidence.filter(
    (item) => item.verification_status === "CONFIRMED",
  ).length;

  return (
    <>
      <section className="pg-hero cp-night">
        <SkyRibbon
          steps={open.map((skill) => skill.skill_name)}
          goal={roleName}
        />
        <div>
          <h1>
            {greeting()}, {profile.display_name}!
          </h1>
          <p>Build your skills, practise out loud and see what to do next.</p>
          <div className="pg-actions">
            <Button onClick={() => onPractise()}>
              <MicIcon size={17} /> Start a mock interview
            </Button>
            <Button variant="secondary" onClick={() => onOpen("roadmap")}>
              See your roadmap <ArrowRightIcon size={16} />
            </Button>
          </div>
        </div>
        <div className="pg-goal">
          {today && (
            <div className="pg-today">
              <small>Today's step</small>
              <strong>{today.skill_name}</strong>
              <p>{reasonFor(today)}</p>
              <Button onClick={() => onPractise(today.skill_id)}>
                <MicIcon size={17} /> Start now
              </Button>
            </div>
          )}
          <small>Your goal</small>
          <strong>{roleName || "Not chosen yet"}</strong>
          {skills.length > 0 ? (
            <>
              <div className="pg-bar" aria-hidden="true">
                <span
                  style={{ width: `${(answered / skills.length) * 100}%` }}
                />
              </div>
              <span>
                {answered} of {skills.length} skills answered well in interviews
              </span>
            </>
          ) : (
            !profile.target_role_id && (
              <Button variant="secondary" onClick={() => onOpen("profile")}>
                Choose a target role
              </Button>
            )
          )}
        </div>
      </section>
      {(records.error || coaching.problem) && (
        <p className="pg-alert" role="alert">
          {records.error || coaching.problem}
        </p>
      )}
      {!records.knowledgeAvailable && (
        <p className="pg-alert" role="status">
          Career knowledge is unavailable right now. Your profile and interview
          practice are still available.
        </p>
      )}
      <dl className="pg-stats">
        <Stat label="Target role" value={roleName || "–"} />
        <Stat
          label="Skills for this role"
          value={skills.length || "–"}
          note={
            skills.length
              ? `${skills.filter((item) => item.resume_status === "SUPPORTED").length} confirmed from your resume`
              : undefined
          }
        />
        <Stat
          label="Learning resources"
          value={coaching.resources.value?.length ?? "–"}
          note={
            coaching.resources.value
              ? `${coaching.resources.value.filter((item) => item.saved).length} saved`
              : undefined
          }
        />
        <Stat
          label="Latest practice score"
          value={latest ? `${latest.percent}%` : "–"}
          note={
            latest
              ? `${INTERVIEW_TYPES[latest.interview_type].title}, checklist estimate`
              : "No scored interview yet"
          }
        />
      </dl>
      <div className="pg-grid pg-three">
        <Card
          title="Skill gap overview"
          action={
            <Button variant="quiet" onClick={() => onOpen("gap")}>
              See all skills
            </Button>
          }
        >
          <WithPlan {...props}>
            {(items) => <SkillGap skills={items} />}
          </WithPlan>
        </Card>
        <Card
          title="Priority learning path"
          action={
            <Button variant="quiet" onClick={() => onOpen("roadmap")}>
              Full roadmap
            </Button>
          }
        >
          <WithPlan {...props}>
            {(items) => (
              <ol className="pg-path">
                {items.slice(0, NEXT_SKILLS).map((skill) => (
                  <li key={skill.skill_id}>
                    <div>
                      <strong>{skill.skill_name}</strong>{" "}
                      <SkillState skill={skill} />
                    </div>
                    <p>{reasonFor(skill)}</p>
                    <Button
                      variant="secondary"
                      onClick={() => onPractise(skill.skill_id)}
                    >
                      Practise {skill.skill_name}
                    </Button>
                  </li>
                ))}
              </ol>
            )}
          </WithPlan>
        </Card>
        {profile.target_role_id && <Assistant token={props.token} />}
      </div>
      <div className="pg-grid pg-wide">
        <Card
          title="Recommended for you"
          action={
            <Button variant="quiet" onClick={() => onOpen("learning")}>
              Learning hub
            </Button>
          }
        >
          {suggestions.length > 0 ? (
            <ul className="pg-resources">
              {suggestions.slice(0, 4).map(({ resource, skill }) => (
                <ResourceCard
                  key={resource.resource_id}
                  resource={resource}
                  reason={`To practise ${skill}`}
                  onSave={coaching.save}
                />
              ))}
            </ul>
          ) : (
            <p className="pg-note">
              Resources appear here when they teach a skill you still need to
              practise.
            </p>
          )}
        </Card>
        <Card title="Recent activity">
          <WhenLoaded
            data={coaching.progress}
            what="activity"
            onRetry={coaching.reload}
          >
            {({ activity }) =>
              activity.length > 0 ? (
                <ul className="pg-activity">
                  {activity.slice(0, 5).map((item) => (
                    <li key={`${item.kind}${item.at}${item.subject}`}>
                      <span>{activityText(item)}</span>
                      <time dateTime={item.at}>{timeAgo(item.at)}</time>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="pg-note">
                  Your interviews, resumes and saved resources will show here.
                </p>
              )
            }
          </WhenLoaded>
        </Card>
      </div>
      <Card
        title="Interview practice"
        action={
          <Button variant="quiet" onClick={() => onOpen("history")}>
            Past interviews
          </Button>
        }
      >
        <InterviewTypes
          types={["technical", "behavioral", "hr", "custom"]}
          onPractise={onPractise}
        />
      </Card>
      <Card
        title="Your progress"
        action={
          <Button variant="quiet" onClick={() => onOpen("analytics")}>
            Analytics
          </Button>
        }
      >
        <div className="pg-progress">
          <Ring
            parts={[{ share: latest?.percent ?? 0, tone: "good" }]}
            label={
              latest
                ? `Latest practice score: ${latest.percent} percent`
                : "No practice score yet"
            }
          >
            <strong>{latest ? `${latest.percent}%` : "–"}</strong>
            <small>latest</small>
          </Ring>
          <dl className="pg-stats">
            <Stat label="Interviews practised" value={interviews.length} />
            <Stat
              label="Days in a row"
              value={dayStreak(interviews.map((item) => item.held_at))}
            />
            <Stat
              label="Confirmed skills"
              value={records.evidenceReady ? confirmed : "–"}
            />
            <Stat
              label="Change since last time"
              value={
                change === null ? "–" : `${change > 0 ? "+" : ""}${change}`
              }
              note={
                change === null
                  ? "Needs two scored interviews of one type"
                  : "percentage points, same interview type"
              }
            />
          </dl>
        </div>
      </Card>
    </>
  );
}
