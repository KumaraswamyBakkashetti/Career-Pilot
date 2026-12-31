import { useState } from "react";
import type { PlannedSkill } from "../../api/coaching";
import { reasonFor } from "../planWording";
import { Galaxy } from "../scene/Galaxy";
import { Button } from "../ui/Button";
import { CloseIcon, MicIcon } from "../ui/Icons";
import type { PageProps } from "./PageProps";
import { SkillState } from "./parts";

/** The role's skills to look around in. The list below has the same content. */
export function SkillSpace({
  skills,
  onPractise,
}: {
  skills: PlannedSkill[];
  onPractise: PageProps["onPractise"];
}) {
  const [selected, setSelected] = useState<PlannedSkill | null>(null);
  const missing = selected?.observations[0]?.missing ?? [];
  return (
    <section className="pg-space cp-night" aria-label="Skill galaxy">
      <Galaxy skills={skills} selected={selected} onSelect={setSelected} />
      <ul className="pg-legend">
        <li className="pg-good">Answered well</li>
        <li className="pg-warn">Practise next</li>
        <li>Not tested yet</li>
      </ul>
      {selected ? (
        <div className="pg-planet" role="status" key={selected.skill_id}>
          <button
            type="button"
            className="pg-close"
            aria-label="Back to all skills"
            onClick={() => setSelected(null)}
          >
            <CloseIcon size={18} />
          </button>
          <h2>{selected.skill_name}</h2>
          <SkillState skill={selected} />
          <p>{reasonFor(selected)}</p>
          {missing.length > 0 && (
            <>
              <h3>Missing last time</h3>
              <ul>
                {missing.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </>
          )}
          <Button onClick={() => onPractise(selected.skill_id)}>
            <MicIcon size={17} /> Practise this skill
          </Button>
        </div>
      ) : (
        <p className="pg-hint" aria-hidden="true">
          Drag to look around. Click a star to visit it.
        </p>
      )}
    </section>
  );
}
