import type { ReactNode } from "react";
import "./ring.css";

export type RingPart = { share: number; tone: "good" | "warn" | "unknown" };

/** A ring chart. Shares are parts of 100, and the label says the same in words. */
export function Ring({
  parts,
  label,
  children,
}: {
  parts: RingPart[];
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="ring" role="img" aria-label={label}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="ring-track" cx="50" cy="50" r="42" />
        {parts.map(({ share, tone }, index) => (
          <circle
            key={tone}
            className={`ring-${tone}`}
            cx="50"
            cy="50"
            r="42"
            pathLength={100}
            strokeDasharray={`${share} 100`}
            strokeDashoffset={
              -parts.slice(0, index).reduce((sum, part) => sum + part.share, 0)
            }
          />
        ))}
      </svg>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}
