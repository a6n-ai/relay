import { MinusIcon, PlusIcon } from "lucide-react";
import { useState, type CSSProperties, type KeyboardEvent } from "react";
import { WEBHOOK_ATTEMPTS_DEFAULT, WEBHOOK_ATTEMPTS_MOST, webhookRetryDelaySeconds } from "../../shared/limits";

// The product's own schedule, in minutes since the first attempt.
const SCHEDULE = Array.from({ length: WEBHOOK_ATTEMPTS_MOST - 1 }).reduce<number[]>((at, _, i) => [...at, at[i] + webhookRetryDelaySeconds(i + 1) / 60], [0]);
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"] as const;
const MAX = 300;
// Waits double, so on a doubling scale the attempts sit evenly apart and each one has room for its label.
const scale = (minute: number) => Math.log2(minute + 1);
const share = (minute: number) => scale(minute) / scale(MAX);

function duration(minutes: number): string {
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  const parts = [h ? `${h} ${h === 1 ? "hour" : "hours"}` : "", m ? `${m} ${m === 1 ? "minute" : "minutes"}` : ""];
  return parts.filter(Boolean).join(" ");
}
const short = (minutes: number) => (minutes < 60 ? `${minutes}` : `${Math.floor(minutes / 60)}h`);

function verdictFor(down: number, attempts: number, landed: number): string {
  if (down === 0) return "Not down at all. The first attempt gets through.";
  const lead = `Down for ${duration(down)}.`;
  if (landed === -1) return `${lead} ${attempts === 1 ? "The only attempt misses" : `All ${attempts} attempts miss`}, so you retry it from the console.`;
  return `${lead} The ${ORDINALS[landed]} attempt gets through after ${duration(SCHEDULE[landed])}.`;
}

/** Webhook retries on a doubling scale. The visitor sets how many attempts Relay makes and how long their server is down. */
export function Retries() {
  const [down, setDown] = useState(10);
  const [attempts, setAttempts] = useState<number>(WEBHOOK_ATTEMPTS_DEFAULT);
  const landed = SCHEDULE.slice(0, attempts).findIndex((minute) => minute >= down);
  const verdict = verdictFor(down, attempts, landed);
  // One key press is one minute, wherever the handle is on the scale.
  function onKeyDown(e: KeyboardEvent) {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    setDown(Math.min(MAX, Math.max(0, down + by)));
  }
  return (
    <div className="retries" style={{ "--down": share(down) } as CSSProperties}>
      <div className="set">
        <p className="verdict" data-missed={landed === -1 ? "" : undefined} aria-live="polite">
          {verdict}
        </p>
        <div className="stepper" role="group" aria-labelledby="attempts-label">
          <span id="attempts-label">Attempts</span>
          <button type="button" aria-label="One attempt fewer" disabled={attempts === 1} onClick={() => setAttempts(attempts - 1)}>
            <MinusIcon aria-hidden />
          </button>
          <output>{attempts}</output>
          <button type="button" aria-label="One attempt more" disabled={attempts === WEBHOOK_ATTEMPTS_MOST} onClick={() => setAttempts(attempts + 1)}>
            <PlusIcon aria-hidden />
          </button>
        </div>
      </div>
      <div className="scale">
        <span className="outage" aria-hidden />
        {SCHEDULE.map((minute, i) => (
          <span
            key={minute}
            className="attempt"
            data-state={i >= attempts ? "off" : i === landed ? "landed" : landed === -1 || i < landed ? "missed" : "unused"}
            style={{ "--at": share(minute) } as CSSProperties}
            aria-hidden
          >
            <i />
            <b>{short(minute)}</b>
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
        <span>Minutes, then hours</span>
      </div>
    </div>
  );
}
