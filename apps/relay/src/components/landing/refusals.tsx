import { MailXIcon } from "lucide-react";
import { DOCS_BASE } from "../../shared/site";

const REFUSALS = [
  { title: "Marketing to someone who unsubscribed", answer: "suppressed", href: `${DOCS_BASE}/audiences/consent/` },
  { title: "Mail to an address that bounced or reported spam", answer: "suppressed", href: `${DOCS_BASE}/audiences/suppressions/` },
  { title: "Marketing with no unsubscribe link", answer: "400 unsubscribe link required", href: `${DOCS_BASE}/sending/streams/` },
  { title: "Mail from an address you never verified", answer: "422 sender_not_verified", href: `${DOCS_BASE}/sending/domains/` },
  { title: "More than your quota", answer: "429 quota_exceeded", href: `${DOCS_BASE}/sending/limits/` },
] as const;

/** Five messages that come in from the edge of the screen and stop at the same line. Each row links to the rule. */
export function Refusals() {
  return (
    <section className="refuses" aria-labelledby="refuses-title">
      <h2 id="refuses-title">What Relay won’t send</h2>
      <ul>
        {REFUSALS.map((r) => (
          <li key={r.title}>
            <a href={r.href}>
              <span className="lane" aria-hidden>
                <span className="halt">
                  <MailXIcon />
                </span>
              </span>
              <span className="what">{r.title}</span>
              <code>{r.answer}</code>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
