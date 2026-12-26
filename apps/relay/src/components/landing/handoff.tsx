import { AppWindowIcon, InboxIcon, MailIcon, MailXIcon, SendIcon, ServerIcon, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";

const STATIONS = ["Your app", "Relay", "Mail provider", "Inbox"] as const;
const START = "POST /api/v1/messages";

type Frame = {
  /** Station the message is at. A fraction puts it between two stations. */
  at: number;
  /** What is recorded at each station. */
  records: readonly string[];
  /** The message stops here and becomes a ring. */
  held?: boolean;
  /** Attempts made on the way to the mail provider, each marked on the line where it turned back. */
  tries?: number;
  /** The second, identical request, on its own carrier. */
  second?: "waiting" | "arrived" | "merged";
};
type Step = { change?: Partial<Omit<Frame, "records">>; record?: readonly [station: number, text: string]; wait: number };
type Case = { id: string; label: string; line: string; steps: readonly Step[] };

const EMPTY: Frame = { at: 0, records: [START, "", "", ""] };

const attempts = [1, 2, 3, 4, 5].flatMap((n): Step[] => [
  { change: { at: 1.62 }, record: [2, `attempt ${n} of 5`], wait: 380 },
  { change: { at: 1, tries: n }, wait: 300 + n * 70 },
]);

const DELIVERED: Case = {
  id: "delivered",
  label: "it goes well",
  line: "Queued, sent, delivered. Every step is on the message’s timeline.",
  steps: [
    { change: { at: 1 }, record: [1, "queued"], wait: 900 },
    { change: { at: 2 }, record: [2, "sent"], wait: 900 },
    { change: { at: 3 }, record: [3, "delivered"], wait: 0 },
  ],
};

const CASES: readonly Case[] = [
  DELIVERED,
  {
    id: "suppressed",
    label: "they unsubscribed",
    line: "Marketing mail to them stops at Relay. It is recorded as suppressed, and nothing is sent.",
    steps: [
      { change: { at: 1 }, wait: 700 },
      { change: { held: true }, record: [1, "suppressed"], wait: 0 },
    ],
  },
  {
    id: "twice",
    label: "your app sends it twice",
    line: "Same idempotency key, so one email goes out. The second call gets the first message’s id.",
    steps: [
      { change: { at: 1 }, record: [1, "queued"], wait: 800 },
      { change: { at: 2 }, record: [2, "sent"], wait: 600 },
      { change: { second: "waiting" }, wait: 350 },
      { change: { at: 3, second: "arrived" }, record: [3, "delivered"], wait: 750 },
      { change: { second: "merged" }, record: [1, "duplicate: true"], wait: 0 },
    ],
  },
  {
    id: "failed",
    label: "the provider is down",
    line: "Relay makes 5 attempts, waits longer after each, then marks the message failed.",
    steps: [{ change: { at: 1 }, record: [1, "queued"], wait: 800 }, ...attempts, { change: { held: true }, record: [1, "failed after 5 attempts"], wait: 0 }],
  },
];

const advance = (frame: Frame, { change, record }: Step): Frame => ({
  ...frame,
  ...change,
  records: record ? frame.records.map((r, i) => (i === record[0] ? record[1] : r)) : frame.records,
});
const endOf = (c: Case) => c.steps.reduce(advance, EMPTY);
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const prefersStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const ICONS: readonly LucideIcon[] = [AppWindowIcon, SendIcon, ServerIcon, InboxIcon];

/** The line of stations with the message on it. Each station has the color of what is recorded there. */
export function Track({ stations, frame }: { stations: readonly string[]; frame: Frame }) {
  return (
    <div className="track" style={{ "--n": frame.at } as CSSProperties}>
      <ol>
        {stations.map((name, i) => {
          const Icon = ICONS[i] ?? MailIcon;
          return (
          <li key={name} data-passed={i <= frame.at ? "" : undefined}>
            <span className="station" aria-hidden>
              <Icon />
            </span>
            <span className="leg" aria-hidden>
              {i === 1 && frame.tries ? Array.from({ length: frame.tries }, (_, n) => <i key={n} />) : null}
            </span>
            <span className="name">{name}</span>
            <code>{frame.records[i]}</code>
          </li>
          );
        })}
      </ol>
      <span className="carrier" data-at={Math.floor(frame.at)} data-held={frame.held ? "" : undefined} aria-hidden>
        <span className="letter">{frame.held ? <MailXIcon /> : <MailIcon />}</span>
      </span>
      {frame.second ? (
        <span className="carrier" data-second={frame.second} data-at={0} aria-hidden>
          <span className="letter">
            <MailIcon />
          </span>
        </span>
      ) : null}
    </div>
  );
}

/**
 * One message crossing four stations, and four things that can happen to it.
 * The server renders the delivered end state, so the figure is complete before scripting and under reduced motion.
 */
export function Handoff() {
  const [current, setCurrent] = useState(DELIVERED);
  const [frame, setFrame] = useState(() => endOf(DELIVERED));
  // Transitions are off while the message goes back to the start, so a new case never slides backwards.
  const [resetting, setResetting] = useState(false);
  const run = useRef(0);

  async function play(next: Case, delay: number) {
    const mine = ++run.current;
    setCurrent(next);
    if (prefersStill()) return setFrame(endOf(next));
    setResetting(true);
    setFrame(EMPTY);
    await pause(60);
    if (mine !== run.current) return;
    setResetting(false);
    await pause(delay);
    for (const step of next.steps) {
      if (mine !== run.current) return;
      setFrame((f) => advance(f, step));
      await pause(step.wait);
    }
  }

  useEffect(() => {
    if (!prefersStill()) void play(DELIVERED, 600);
    return () => {
      run.current++;
    };
  }, []);

  return (
    <figure className="handoff" data-case={current.id} data-resetting={resetting ? "" : undefined} aria-label="What happens to one message">
      <Track stations={STATIONS} frame={frame} />
      <figcaption>
        <div className="cases" role="group" aria-labelledby="when">
          <span id="when">What happens when</span>
          {CASES.map((c) => (
            <button key={c.id} type="button" aria-pressed={c === current} onClick={(e) => {
                // On a phone the last stations sit below the choices, so a tap brings the whole line into view.
                e.currentTarget.closest("figure")?.scrollIntoView({ block: "nearest", behavior: prefersStill() ? "auto" : "smooth" });
                void play(c, 200);
              }}>
              {c.label}
            </button>
          ))}
        </div>
        <p aria-live="polite">{current.line}</p>
      </figcaption>
    </figure>
  );
}
