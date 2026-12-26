import { DOCS_BASE } from "../../shared/site";
import mailDark from "./shots/mail-dark.webp";
import mailLight from "./shots/mail-light.webp";

const KINDS = [
  { title: "One for each teammate", line: "ravi@yourcompany.com is their inbox, and how they sign in." },
  { title: "One for the whole team", line: "Share support@ or orders@. Everyone you allow reads and answers the same mail." },
  { title: "One view per customer", line: "Everything a person wrote to you, and everything you sent them, in one conversation." },
] as const;

/** The team's own mail. The window is the real console with sample mail. */
export function Mailboxes() {
  return (
    <div className="mailboxes">
      <figure className="shot">
        <img className="on-dark" src={mailDark} width={2560} height={1600} loading="lazy" alt="A shared support mailbox in the Relay console, with a customer’s conversation open." />
        <img className="on-light" src={mailLight} width={2560} height={1600} loading="lazy" alt="A shared support mailbox in the Relay console, with a customer’s conversation open." />
      </figure>
      <ul className="kinds">
        {KINDS.map((k) => (
          <li key={k.title}>
            <h3>{k.title}</h3>
            <p>{k.line}</p>
          </li>
        ))}
      </ul>
      <p className="terms">
        <strong>Up to 100 mailboxes in beta.</strong> You pay for storage in GB, not for seats. <a href={`${DOCS_BASE}/team/mailboxes/`}>Read about mailboxes</a>
      </p>
    </div>
  );
}
