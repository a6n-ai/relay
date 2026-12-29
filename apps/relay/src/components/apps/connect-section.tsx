import { Badge } from "../kit/badge";
import { Button } from "../kit/button";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Entity, EntityContent } from "../kit/entity";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { formatDate, formatWhen } from "../lib/format-date";
import { SITE_ORIGIN } from "../../shared/site";
import { EntitySection } from "../page/entity-section";
import { CellWhen } from "../page/resource-table";

type Hook = { kind: string; url: string | null; binding?: string | null; enabled: boolean } | null;

const HTTP = `curl ${SITE_ORIGIN}/api/v1/segments \\
  -H "Authorization: Bearer $RELAY_API_KEY"`;

const BINDING = `// wrangler.jsonc
"services": [{ "binding": "RELAY", "service": "relay", "entrypoint": "RelayRpc" }]

// Save the key first: npx wrangler secret put RELAY_API_KEY
const segments = await env.RELAY.listSegments(env.RELAY_API_KEY);`;

function peopleSource(hook: Hook): string {
  if (!hook) return "Uses the segments in Relay.";
  if (!hook.enabled) return "Turned off.";
  return hook.kind === "binding" ? `Through the binding ${hook.binding ?? ""}`.trim() : (hook.url ?? "");
}

// `sameAccount`: a binding only works between Workers in Relay's own Cloudflare account, so other clients see the HTTP way alone.
export function ConnectSection({ appId, hook, lastRequest, sameAccount }: { appId: string; hook: Hook; lastRequest: number | null; sameAccount: boolean }) {
  const [way, setWay] = useState(sameAccount ? "binding" : "http");
  const binding = way === "binding";
  return (
    <div className="grid gap-4">
      <EntitySection empty={null} title="Connect your app" description="Your app calls Relay with one of the API keys above.">
        <Entity right={<Badge variant={lastRequest ? "secondary" : "outline"}>{lastRequest ? "Connected" : "Not connected"}</Badge>}>
          <EntityContent
            fill
            title="Your app calls Relay"
            description={lastRequest ? <>Last call <CellWhen when={formatDate(lastRequest)} text={formatWhen(lastRequest)} /></> : "No key has been used yet."}
          />
        </Entity>
        <Entity
          right={
            <Button variant="outline" render={<Link to="/apps/$appId/settings" params={{ appId }} search={{ tab: "audience" }} />}>
              View audience
            </Button>
          }
        >
          <EntityContent fill title="Campaign audience" description={peopleSource(hook)} />
        </Entity>
      </EntitySection>
      {sameAccount ? (
        <div>
          <SegmentedControl label="How to connect" value={way} onChange={setWay}>
            <SegmentedControlItem value="binding" label="Worker binding" />
            <SegmentedControlItem value="http" label="HTTP API" />
          </SegmentedControl>
        </div>
      ) : null}
      <CodeBlock language={binding ? "ts" : "bash"} title={sameAccount ? undefined : "HTTP API"} code={binding ? BINDING : HTTP} hasCopyButton />
      <p className="text-xs text-muted-foreground">
        <a className="underline underline-offset-4" href={binding ? "/docs/worker-binding/" : "/docs/api/"}>
          {binding ? "See every binding method" : "See the API reference"}
        </a>
      </p>
    </div>
  );
}
