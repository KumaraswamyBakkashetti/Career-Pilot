import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export type Exchange = { label: string; question: string; answer: string };

const NEAR_THE_END = 48;

/** Finished answers. Follows new ones unless the reader has scrolled back. */
export function Conversation({
  exchanges,
  children,
}: {
  exchanges: Exchange[];
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  const title = useId();

  useEffect(() => {
    const element = panel.current;
    if (element && follow) element.scrollTop = element.scrollHeight;
  }, [exchanges.length, follow]);

  return (
    <aside className="iv-side" aria-labelledby={title}>
      <h2 id={title}>Conversation</h2>
      <div
        className="iv-conversation"
        ref={panel}
        tabIndex={0}
        role="group"
        aria-labelledby={title}
        onScroll={({ currentTarget: element }) =>
          setFollow(
            element.scrollHeight - element.scrollTop - element.clientHeight <
              NEAR_THE_END,
          )
        }
      >
        {exchanges.map((item, index) => (
          <article key={index}>
            <span>{item.label}</span>
            <p>{item.question}</p>
            <p className="iv-said">{item.answer}</p>
          </article>
        ))}
        {exchanges.length === 0 && (
          <p className="iv-placeholder">
            Your finished answers will appear here.
          </p>
        )}
      </div>
      <p className="iv-note">{children}</p>
    </aside>
  );
}
