import { type ReactNode, useEffect, useRef, useState } from "react";
import { DOCS_BASE, SITE_ORIGIN } from "../../shared/site";
import { Retries } from "./retries";

type Tone = "queued" | "delivered" | "reply" | "failed";
type Line = { label: string; at: string; tone: Tone | "sent" };
type Chapter = { tone: Tone; title: string; text: string; href: string; link: string; lines: readonly Line[]; show: ReactNode };

/** One example email, order 4182 from the hero, followed to the end. Times carry on from the hero's front card. */
const CHAPTERS: readonly Chapter[] = [
  {
    tone: "queued",
    title: "Your app asks once",
    text: "One HTTPS request, no SDK. Relay answers right away and keeps the email safe until it goes out.",
    href: `${DOCS_BASE}/quickstart/`,
    link: "Send a first message",
    lines: [{ label: "Queued", at: "12:04:11", tone: "queued" }],
    show: (
      <pre tabIndex={0} aria-label="The request">
        <code>
          {`POST ${SITE_ORIGIN.replace("https://", "")}/api/v1/messages

{
  "stream": "tracked",
  "to": "ada@northwind.test",
  "subject": "Your receipt for order 4182",
  "text": "Thank you, Ada."
}`}
        </code>
      </pre>
    ),
  },
  {
    tone: "delivered",
    title: "You see it land",
    text: "Sent, delivered, opened. Each one is written down with its time, so “did it go out?” has an answer.",
    href: `${DOCS_BASE}/sending/messages/`,
    link: "What a record holds",
    lines: [
      { label: "Sent", at: "12:04:12", tone: "sent" },
      { label: "Delivered", at: "12:04:14", tone: "delivered" },
      { label: "Opened", at: "12:31:40", tone: "delivered" },
    ],
    show: (
      <dl className="spans">
        <div>
          <dt>to arrive</dt>
          <dd>3 seconds</dd>
        </div>
        <div>
          <dt>until Ada opened it</dt>
          <dd>27 minutes</dd>
        </div>
      </dl>
    ),
  },
  {
    tone: "reply",
    title: "Ada writes back",
    text: "The reply lands in your team’s mailbox, under the email it answers.",
    href: `${DOCS_BASE}/team/mailboxes/`,
    link: "How mailboxes work",
    lines: [{ label: "Reply received", at: "12:40:05", tone: "reply" }],
    show: (
      <ul className="thread">
        <li>
          <strong>Ada</strong>
          <p>Can you send this receipt to my accounts team too?</p>
        </li>
        <li data-ours>
          <strong>Northwind support</strong>
          <p>Done. They have a copy of order 4182 now.</p>
        </li>
      </ul>
    ),
  },
  {
    tone: "failed",
    title: "Your server is down",
    text: "Relay was about to tell your app about the reply. It tries again, as many times as you choose, from 1 to 10.",
    href: `${DOCS_BASE}/webhooks/events/`,
    link: "How webhooks retry",
    lines: [
      { label: "Webhook failed", at: "12:40:06", tone: "failed" },
      { label: "Webhook accepted", at: "12:55:06", tone: "delivered" },
    ],
    show: <Retries />,
  },
];

/** The chapter whose middle has passed the reading line. Without scripts the record simply shows every line. */
function useChapter() {
  const list = useRef<HTMLOListElement>(null);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const items = [...(list.current?.children ?? [])];
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setAt(items.indexOf(e.target));
      },
      { rootMargin: "-50% 0px -50% 0px" },
    );
    for (const item of items) seen.observe(item);
    setAt((now) => now ?? 0);
    return () => seen.disconnect();
  }, []);
  return { list, at };
}

export function Story() {
  const { list, at } = useChapter();
  const shown = at ?? CHAPTERS.length - 1;
  return (
    <section className="story" data-chapter={CHAPTERS[at ?? 0].tone} aria-labelledby="story-title">
      <div className="wrap">
        <h2 id="story-title">Follow one email</h2>
        <div className="reel">
          <ol ref={list} className="chapters">
            {CHAPTERS.map((c) => (
              <li key={c.title}>
                <h3>{c.title}</h3>
                <p>{c.text}</p>
                <div className="exhibit">{c.show}</div>
                <a href={c.href}>{c.link}</a>
              </li>
            ))}
          </ol>
          <figure className="running">
            <div className="sheet">
              <p className="who">
                <span>ada@northwind.test</span>
                <span>Example data</span>
              </p>
              <p className="subject">Your receipt for order 4182</p>
              <ol>
                {CHAPTERS.flatMap((c, i) =>
                  c.lines.map((l) => (
                    <li key={l.label} data-tone={l.tone} data-due={i > shown || undefined}>
                      <strong>{l.label}</strong>
                      <time>{l.at}</time>
                    </li>
                  )),
                )}
              </ol>
            </div>
          </figure>
        </div>
      </div>
    </section>
  );
}
