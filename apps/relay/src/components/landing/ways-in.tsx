import { type ReactNode, useRef, useState } from "react";
import { Button } from "@foundry/ui/admin/button";
import { showError } from "@foundry/ui/toast";
import { DOCS_BASE, SITE_ORIGIN } from "../../shared/site";
import { useTabs } from "./use-tabs";

type Way = { id: string; title: string; line: string; href: string; link: string; code: ReactNode; answer?: ReactNode };

const BODY = `"stream": "transactional",
    "to": "ada@northwind.test",
    "subject": "Welcome aboard",
    "html": "<p>Your account is ready.</p>",
    "text": "Your account is ready."`;
const REFERENCE = { href: `${DOCS_BASE}/api/messages/`, link: "Read the messages reference" };
const ANSWER = (
  <>
    {"\n\n"}
    <em>202</em>
    {`
{
  "messageId": "msg_…",
  "status": "queued",
  "duplicate": false
}`}
  </>
);

const WAYS: readonly Way[] = [
  {
    id: "curl",
    title: "cURL",
    line: "Try it from a terminal.",
    ...REFERENCE,
    code: (
      <>
        <b>curl</b>
        {` ${SITE_ORIGIN}/api/v1/messages \\
  -H "Authorization: Bearer $RELAY_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    ${BODY}
  }'`}
      </>
    ),
    answer: ANSWER,
  },
  {
    id: "node",
    title: "Node.js",
    line: "The fetch you already have.",
    ...REFERENCE,
    code: (
      <>
        {"const res = await "}
        <b>fetch</b>
        {`("${SITE_ORIGIN}/api/v1/messages", {
  method: "POST",
  headers: {
    "Authorization": \`Bearer \${process.env.RELAY_API_KEY}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    ${BODY}
  }),
});`}
      </>
    ),
    answer: ANSWER,
  },
  {
    id: "python",
    title: "Python",
    line: "With requests, or any HTTP client.",
    ...REFERENCE,
    code: (
      <>
        {"import os, requests\n\nres = "}
        <b>requests.post</b>
        {`(
  "${SITE_ORIGIN}/api/v1/messages",
  headers={"Authorization": f"Bearer {os.environ['RELAY_API_KEY']}"},
  json={
    ${BODY}
  },
)`}
      </>
    ),
    answer: ANSWER,
  },
];
const IDS = WAYS.map((w) => w.id);

/** One example, its link, and a button that copies the request without the answer under it. */
function Example({ way }: { way: Way }) {
  const request = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState<"Copied" | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(request.current?.textContent ?? "");
      setCopied("Copied");
    } catch {
      showError("Could not copy. Select the example and copy it.");
    }
  }
  return (
    <>
      <pre tabIndex={0} aria-label={`${way.title}, example`}>
        <code ref={request}>{way.code}</code>
        {way.answer ? <code>{way.answer}</code> : null}
      </pre>
      <div className="after">
        <a href={way.href}>{way.link}</a>
        <Button type="button" variant="outline" className="outlined" onClick={() => void copy()} onBlur={() => setCopied(null)}>
          <span aria-live="polite">{copied ?? "Copy example"}</span>
        </Button>
      </div>
    </>
  );
}

export function WaysIn() {
  const tabs = useTabs(IDS);
  return (
    <div className="ways">
      <div role="tablist" aria-label="Ways to send" aria-orientation="vertical">
        {WAYS.map((w, i) => (
          <button key={w.id} {...tabs.tab(i)}>
            <span className="pick" aria-hidden />
            <strong>{w.title}</strong>
            <span>{w.line}</span>
          </button>
        ))}
      </div>
      <div className="panels">
        {WAYS.map((w, i) => (
          <div key={w.id} {...tabs.panel(i)}>
            <Example way={w} />
          </div>
        ))}
      </div>
    </div>
  );
}
