import { Button } from "@foundry/ui/button";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { readPreheader, withPreheader } from "@relay/email/preheader";
import type { Plugin } from "prettier";
import { lazy, Suspense, useEffect, useState } from "react";
import { EmailPreview } from "./email-preview";
import { failureCopy } from "./error-state";

// CodeMirror stays out of the server bundle and the first paint: it loads when the editor mounts in the browser.
const EmailCodePane = lazy(() => import("./email-code-pane"));

/** The html without our hidden preheader block: what the author writes, and what "has content" means. */
export const bodyOf = (value: string): string => withPreheader(value, "");

async function format(source: string): Promise<string> {
  const prettier = await import("prettier/standalone");
  const html: unknown = await import("prettier/plugins/html");
  return prettier.format(source, { parser: "html", plugins: [(html as { default?: Plugin }).default ?? (html as Plugin)], printWidth: 100 });
}

type Props = {
  value: string;
  onChange: (html: string) => void;
  /** Merge fields the code pane completes and accepts, e.g. `contact.first_name`. */
  variables: readonly string[];
  /** Preview values for the merge fields. */
  samples?: Record<string, string>;
  disabled?: boolean;
};

/** Email html with a code pane, a preheader line and a live preview. The preheader lives in the html, so one string is the whole email. */
export function EmailEditor({ value, onChange, variables, samples, disabled }: Props) {
  const [error, setError] = useState<string>();
  // CodeMirror is browser-only: the server renders the placeholder, so its modules never load there.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const preheader = readPreheader(value);
  const body = bodyOf(value);

  const run = async () => {
    setError(undefined);
    try {
      onChange(withPreheader(await format(body), preheader));
    } catch (e) {
      setError(`Could not format this html. ${failureCopy(e)}`);
    }
  };

  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="relay-email-preheader">Preheader</Label>
        <Input id="relay-email-preheader" value={preheader} disabled={disabled} placeholder="The line inboxes show after the subject" onChange={(e) => onChange(withPreheader(body, e.target.value))} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="grid min-w-0 gap-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium">HTML</p>
            <Button variant="outline" disabled={disabled || !body.trim()} onClick={() => void run()}>
              Format
            </Button>
          </div>
          <div className="h-[60vh] min-h-[420px] overflow-hidden rounded-(--ui-radius-card) border">
            {mounted ? (
              <Suspense fallback={<p className="p-3 text-sm text-muted-foreground">Loading editor</p>}>
                <EmailCodePane value={body} variables={variables} label="Email HTML" readOnly={disabled} onChange={(next) => onChange(withPreheader(next, preheader))} />
              </Suspense>
            ) : (
              <p className="p-3 text-sm text-muted-foreground">Loading editor</p>
            )}
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        <div className="grid min-w-0 content-start gap-2">
          <p className="text-sm font-medium">Preview</p>
          <EmailPreview html={value} samples={samples} />
        </div>
      </div>
    </div>
  );
}
