import type { ReactNode } from "react";
import { DOCS_BASE } from "../../shared/site";
import { SceneTile } from "./scene-tile";

const KINDS: { title: string; line: string; detail: ReactNode }[] = [
  {
    title: "One for each teammate",
    line: "ravi@yourcompany.com is their inbox, and how they sign in.",
    detail: (
      <div className="slip">
        <span className="face">RP</span>
        <span>
          <b>Ravi Patel</b>
          ravi@northwind.test
        </span>
      </div>
    ),
  },
  {
    title: "One for the whole team",
    line: "Share support@ or orders@. Everyone you allow reads and answers the same mail.",
    detail: (
      <>
        <div className="slip" data-behind>
          <b>orders@northwind.test</b>
        </div>
        <div className="slip">
          <b>support@northwind.test</b>
          <span className="faces">
            <span className="face">RP</span>
            <span className="face">AD</span>
            <span className="face">JL</span>
          </span>
        </div>
      </>
    ),
  },
  {
    title: "One view per customer",
    line: "Everything a person wrote to you, and everything you sent them, in one conversation.",
    detail: (
      <>
        <p className="note">Do you ship to Norway?</p>
        <p className="note" data-mine>
          Yes, to Bergen in four days.
        </p>
      </>
    ),
  },
];

/** The team's own mail. */
export function Mailboxes() {
  return (
    <div className="mailboxes">
      <SceneTile
        scene="mail"
        label="A shared support mailbox in the Relay console. Mia asks to change a delivery address, someone on the team replies, and Mia writes back to say thank you."
      />
      <ul className="kinds">
        {KINDS.map((k) => (
          <li key={k.title}>
            <div className="detail" aria-hidden>
              {k.detail}
            </div>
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
