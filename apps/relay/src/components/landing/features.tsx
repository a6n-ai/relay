import type { ReactNode } from "react";
import { DOCS_BASE } from "../../shared/site";
import { REFUSALS } from "./refusals";
import { Retries } from "./retries";

function Cell({ span, title, line, href, children }: { span: "wide" | "half" | "full"; title: string; line: ReactNode; href: string; children: ReactNode }) {
  return (
    <article className="feature" data-span={span}>
      <div className="show">{children}</div>
      <h3>
        <a href={href}>{title}</a>
      </h3>
      <p>{line}</p>
    </article>
  );
}

const STREAMS = [
  { name: "transactional", use: "Receipts and password resets", tone: "delivered" },
  { name: "tracked", use: "One to one, with opens and clicks", tone: "sent" },
  { name: "marketing", use: "Campaigns, with an unsubscribe link", tone: "queued" },
] as const;

export function Features() {
  return (
    <div className="features">
      <Cell span="wide" title="Replies become conversations" line="Give an app an address on your domain. Your team reads and answers in one inbox." href={`${DOCS_BASE}/team/mailboxes/`}>
        <ol className="thread">
          <li>
            <strong>Ada</strong>
            <p>Can you send this receipt to my accounts team too?</p>
          </li>
          <li data-ours>
            <strong>Northwind support</strong>
            <p>Done. They have a copy of order 4182 now.</p>
          </li>
          <li>
            <strong>Ada</strong>
            <p>Got it, thank you.</p>
          </li>
        </ol>
      </Cell>
      <Cell span="half" title="Three streams, kept apart" line="Someone who leaves your newsletter still gets their receipts." href={`${DOCS_BASE}/sending/streams/`}>
        <ul className="streams">
          {STREAMS.map((s) => (
            <li key={s.name} data-tone={s.tone}>
              <code>{s.name}</code>
              <span>{s.use}</span>
            </li>
          ))}
        </ul>
      </Cell>
      <Cell span="full" title="Webhooks that wait for you" line="If your server is down, Relay tries again. You choose how many times, from 1 to 10." href={`${DOCS_BASE}/webhooks/retries/`}>
        <Retries />
      </Cell>
      <Cell span="half" title="Signed, so you can check" line="Every webhook carries an HMAC of its body, made with a secret only you hold." href={`${DOCS_BASE}/webhooks/signatures/`}>
        <pre className="signed">
          <code>
            {"POST /relay-events\n"}
            <b>x-relay-signature</b>
            {": sha256=3f5c…\n\n"}
            {'{ "event": '}
            <em>"message.bounced"</em>
            {" }"}
          </code>
        </pre>
      </Cell>
      <Cell span="wide" title="It says no, and says why" line="Mail that would hurt your domain stops here, with an answer you can act on." href={`${DOCS_BASE}/help/errors/`}>
        <ul className="refused">
          {REFUSALS.map((r) => (
            <li key={r.title}>
              <span>{r.title}</span>
              <code>{r.answer}</code>
            </li>
          ))}
        </ul>
      </Cell>
    </div>
  );
}
