import { DOCS_BASE } from "../../shared/site";

/** What Relay turns away, with the answer its API gives (docs: help/errors). */
const REFUSALS = [
  { title: "Marketing to someone who unsubscribed", answer: "suppressed" },
  { title: "Mail to an address that bounced or reported spam", answer: "suppressed" },
  { title: "Marketing with no unsubscribe link", answer: "400 unsubscribe link required" },
  { title: "Mail from an address you never verified", answer: "422 sender_not_verified" },
  { title: "More than your quota", answer: "429 quota_exceeded" },
] as const;

export function Refusals() {
  return (
    <>
      <ul className="refused">
        {REFUSALS.map((r) => (
          <li key={r.title}>
            <span>{r.title}</span>
            <code>{r.answer}</code>
          </li>
        ))}
      </ul>
      <p className="terms">
        Someone who leaves your newsletter still gets their receipts. <a href={`${DOCS_BASE}/sending/streams/`}>How streams keep them apart</a>
      </p>
    </>
  );
}
