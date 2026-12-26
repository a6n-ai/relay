import { useState, type CSSProperties, type KeyboardEvent } from "react";

// Webhook attempts in minutes since the first: waits of 1, 2, 4, 8 and 16 (docs: webhooks/retries).
const ATTEMPTS = [0, 1, 3, 7, 15, 31] as const;
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth"] as const;
const MAX = 40;
// Every wait is twice the one before, so on a doubling scale the attempts sit evenly apart and each one has room for its label.
const scale = (minute: number) => Math.log2(minute + 1);
const share = (minute: number) => scale(minute) / scale(MAX);

function verdictFor(down: number, landed: number): string {
  if (down === 0) return "Not down at all. The first attempt gets through.";
  const lead = `Down for ${down} ${down === 1 ? "minute" : "minutes"}.`;
  if (landed === -1) return `${lead} All six attempts miss, and you retry it from the console.`;
  return `${lead} The ${ORDINALS[landed]} attempt gets through at minute ${ATTEMPTS[landed]}.`;
}

/** Webhook retries on a doubling scale. The slider sets how long the visitor's server is down. */
export function Retries() {
  const [down, setDown] = useState(10);
  const landed = ATTEMPTS.findIndex((minute) => minute >= down);
  const verdict = verdictFor(down, landed);
  // One key press is one minute, wherever the handle is on the scale.
  function onKeyDown(e: KeyboardEvent) {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    setDown(Math.min(MAX, Math.max(0, down + by)));
  }
  return (
    <div className="retries" style={{ "--down": share(down) } as CSSProperties}>
      <p className="verdict">{verdict}</p>
      <div className="scale">
        <span className="outage" aria-hidden />
        {ATTEMPTS.map((minute, i) => (
          <span
            key={minute}
            className="attempt"
            data-state={i === landed ? "landed" : landed === -1 || i < landed ? "missed" : "unused"}
            style={{ "--at": share(minute) } as CSSProperties}
            aria-hidden
          >
            <i />
            <b>{minute}</b>
          </span>
        ))}
        <span className="grip" aria-hidden>
          Drag
        </span>
        <input
          type="range"
          min={0}
          max={scale(MAX)}
          step="any"
          value={scale(down)}
          onChange={(e) => setDown(Math.round(2 ** Number(e.target.value) - 1))}
          onKeyDown={onKeyDown}
          aria-label="Minutes your server is down"
          aria-valuetext={verdict}
        />
      </div>
      <div className="ends">
        <span>Your server goes down</span>
        <span>Minutes later</span>
      </div>
    </div>
  );
}
