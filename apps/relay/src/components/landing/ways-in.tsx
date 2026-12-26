import { type ReactNode, useRef, useState } from "react";
import { Button } from "@foundry/ui/admin/button";
import { DOCS_BASE, SITE_ORIGIN } from "../../shared/site";
import { useTabs } from "./use-tabs";

type Way = { id: string; title: string; line: string; href: string; link: string; code: ReactNode; answer?: ReactNode };

const WAYS: readonly Way[] = [
  {
    id: "http",
    title: "An API key",
    line: "Plain HTTP and JSON, from any server you run.",
    href: `${DOCS_BASE}/api/messages/`,
    link: "Read the messages reference",
    code: (
      <>
        <b>{`curl ${SITE_ORIGIN}/api/v1/messages`}</b>
        {` \\
  -H "Authorization: Bearer $RELAY_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "stream": "transactional",
    "to": "ada@northwind.test",
    "subject": "Welcome aboard",
    "html": "<p>Your account is ready.</p>",
    "text": "Your account is ready."
  }'`}
      </>
    ),
    answer: (
      <>
        {"\n\n"}
        <b>202</b>
        {`
{
  "messageId": "msg_…",
  "status": "queued",
  "duplicate": false
}`}
      </>
    ),
  },
  {
    id: "binding",
    title: "A service binding",
    line: "For Cloudflare Workers. Same key, same checks, no HTTP request.",
    href: `${DOCS_BASE}/worker-binding/`,
    link: "Read the binding guide",
    code: (
      <>
        {`// wrangler.jsonc
"services": [
  { "binding": "RELAY", "service": "relay", "entrypoint": "RelayRpc" }
]

// worker.ts
const sent = `}
        <b>{"await env.RELAY.send(env.RELAY_API_KEY, {"}</b>
        {`
  stream: "transactional",
  to: "ada@northwind.test",
  subject: "Welcome aboard",
  html: "<p>Your account is ready.</p>",
  text: "Your account is ready.",
`}
        <b>{"});"}</b>
      </>
    ),
  },
];
const IDS = WAYS.map((w) => w.id);

/** One example, its link, and a button that copies the request without the answer under it. */
function Example({ way }: { way: Way }) {
  const request = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState<"Copied" | "Copy failed" | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(request.current?.textContent ?? "");
      setCopied("Copied");
    } catch {
      setCopied("Copy failed");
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
