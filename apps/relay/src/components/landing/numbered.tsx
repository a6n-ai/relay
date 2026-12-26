import type { CSSProperties } from "react";

/** Steps that happen in order, as a line of numbered stations with the dot moving along it. */
export function Numbered({ steps }: { steps: readonly { title: string; line: string }[] }) {
  return (
    <div className="route" data-steps={steps.length} style={{ "--steps": steps.length } as CSSProperties}>
      <ol className="numbered">
        {steps.map((s) => (
          <li key={s.title}>
            <h3>{s.title}</h3>
            <p>{s.line}</p>
          </li>
        ))}
      </ol>
      <span className="carrier" aria-hidden>
        <span className="disc" />
      </span>
    </div>
  );
}
