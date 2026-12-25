import type { InterviewFeedback } from "../api/interview";

/** Exploratory comparison of one answer with a draft reference answer. */
export function ReferenceFeedback({
  feedback,
}: {
  feedback: InterviewFeedback;
}) {
  const groups = feedback.concept_keyword_groups;
  const lists = [
    { title: "You mentioned", items: groups.filter((group) => group.matched) },
    { title: "To revisit", items: groups.filter((group) => !group.matched) },
  ];
  return (
    <div className="ir-reference" role="status">
      <dl>
        <div>
          <dt>Similarity to the reference</dt>
          <dd>{feedback.semantic_similarity.toFixed(3)}</dd>
        </div>
        <div>
          <dt>Key ideas mentioned</dt>
          <dd>
            {lists[0]!.items.length} of {groups.length}
          </dd>
        </div>
      </dl>
      {lists.map(
        ({ title, items }) =>
          items.length > 0 && (
            <div key={title}>
              <h3>{title}</h3>
              <ul>
                {items.map((group, index) => (
                  <li key={index}>{group.aliases.join(", ")}</li>
                ))}
              </ul>
            </div>
          ),
      )}
      <p>
        <b>Draft reference:</b> {feedback.reference}
      </p>
      <p className="iv-note">{feedback.warning}</p>
    </div>
  );
}
