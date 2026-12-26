import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

type Tone = "queued" | "sent" | "delivered" | "failed";
type Step = readonly [label: string, at: string, tone: Tone];
type Mail = { to: string; subject: string; steps: readonly Step[]; note: string };

const QUEUED = (at: string): Step => ["Queued", at, "queued"];
const SENT = (at: string): Step => ["Sent", at, "sent"];
const DELIVERED = (at: string): Step => ["Delivered", at, "delivered"];

/** Example mail, newest first. The labels are the ones the console's timeline uses. */
const MAIL: readonly Mail[] = [
  {
    to: "ada@northwind.test",
    subject: "Your receipt for order 4182",
    steps: [QUEUED("12:04:11"), SENT("12:04:12"), DELIVERED("12:04:14"), ["Opened", "12:31:40", "delivered"]],
    note: "Ada opened it 27 minutes later.",
  },
  {
    to: "theo@oldmailbox.test",
    subject: "Your invoice for November",
    steps: [QUEUED("11:58:02"), SENT("11:58:03"), ["Bounced", "11:58:05", "failed"]],
    note: "That mailbox is gone, so Relay stops mailing it.",
  },
  {
    to: "lee@fieldnotes.test",
    subject: "Spring sale starts Friday",
    steps: [["Suppressed", "11:40:26", "failed"]],
    note: "Lee unsubscribed. This one never left.",
  },
  {
    to: "sam@brightside.test",
    subject: "Welcome aboard",
    steps: [QUEUED("11:32:47"), SENT("11:32:48"), DELIVERED("11:32:50"), ["Clicked", "11:36:09", "delivered"]],
    note: "Sam followed the link to set up an account.",
  },
  { to: "mia@harbor.test", subject: "Your sign-in code", steps: [QUEUED("11:20:15"), SENT("11:20:15"), DELIVERED("11:20:17")], note: "Two seconds, from your app to the inbox." },
  { to: "ines@brightside.test", subject: "Your order has shipped", steps: [QUEUED("11:07:30"), SENT("11:07:31"), DELIVERED("11:07:34")], note: "Delivered, and not opened yet." },
  { to: "noor@paperlane.test", subject: "Reset your password", steps: [QUEUED("10:51:08"), SENT("10:51:09")], note: "Sent. The mailbox has not answered yet." },
  { to: "kai@harbor.test", subject: "Your receipt for order 4181", steps: [QUEUED("10:44:52"), SENT("10:44:53"), DELIVERED("10:44:55")], note: "Delivered, and not opened yet." },
  {
    to: "rosa@fieldnotes.test",
    subject: "Your trial ends in 3 days",
    steps: [QUEUED("10:30:00"), SENT("10:30:01"), DELIVERED("10:30:04"), ["Opened", "10:42:18", "delivered"]],
    note: "Rosa opened it 12 minutes later.",
  },
  { to: "omar@paperlane.test", subject: "Your sign-in code", steps: [QUEUED("10:12:33"), SENT("10:12:34"), DELIVERED("10:12:36")], note: "Three seconds, from your app to the inbox." },
];
/** The drawer opens this far in, then flicks forward to the newest. */
const OPENS_AT = 4;

/** Every email as a card in a drawer. The one in front shows its whole record; the ones behind show who, when and how it ended. */
export function RecordDrawer() {
  const [front, setFront] = useState(0);
  const touched = useRef(false);
  const from = useRef<number | null>(null);

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let at = OPENS_AT;
    setFront(at);
    const timer = setInterval(() => {
      if (touched.current || at === 0) return clearInterval(timer);
      setFront(--at);
    }, 260);
    return () => clearInterval(timer);
  }, []);

  function show(i: number) {
    touched.current = true;
    setFront(Math.min(MAIL.length - 1, Math.max(0, i)));
  }
  function onKeyDown(e: KeyboardEvent) {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    show(front + by);
  }
  function onPointerUp(e: PointerEvent) {
    const moved = from.current === null ? 0 : e.clientX - from.current;
    from.current = null;
    if (Math.abs(moved) > 40) show(front + (moved < 0 ? 1 : -1));
  }

  return (
    <figure className="drawer" onKeyDown={onKeyDown}>
      <ol
        className="cards"
        aria-label="Example emails, newest first"
        onPointerDown={(e) => {
          from.current = e.clientX;
        }}
        onPointerUp={onPointerUp}
      >
        {MAIL.map((m, i) => {
          const last = m.steps[m.steps.length - 1];
          return (
            <li
              key={m.to}
              className="card"
              data-tone={last[2]}
              data-front={i === front ? "" : undefined}
              data-gone={i < front ? "" : undefined}
              data-near={i > front && i <= front + 4 ? "" : undefined}
              aria-hidden={i !== front}
              style={{ "--d": i - front, zIndex: MAIL.length - i } as CSSProperties}
              onClick={i > front ? () => show(i) : undefined}
            >
              <p className="tab">
                <span>{m.to}</span>
                <b>{last[0]}</b>
                <time>{last[1]}</time>
              </p>
              <div className="body">
                <p className="subject">{m.subject}</p>
                <ol className="steps">
                  {m.steps.map(([label, at, tone], n) => (
                    <li key={label} data-tone={tone} style={{ "--n": n } as CSSProperties}>
                      <strong>{label}</strong>
                      <time>{at}</time>
                    </li>
                  ))}
                </ol>
                <p className="note">{m.note}</p>
              </div>
            </li>
          );
        })}
      </ol>
      <figcaption>
        <span>Example data</span>
        <span className="flick" role="group" aria-label="Flick through the emails">
          <button type="button" aria-label="Newer email" disabled={front === 0} onClick={() => show(front - 1)}>
            <ChevronLeftIcon aria-hidden />
          </button>
          <output>
            {front + 1} of {MAIL.length}
          </output>
          <button type="button" aria-label="Older email" disabled={front === MAIL.length - 1} onClick={() => show(front + 1)}>
            <ChevronRightIcon aria-hidden />
          </button>
        </span>
      </figcaption>
    </figure>
  );
}
