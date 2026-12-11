import { Tabs, TabsList, TabsTrigger } from "@foundry/ui/tabs";
import { useState } from "react";

const FIELD = /\{\{\s*([\w.]+)\s*(?:\|([^}]*))?\}\}/g;

/** Merge fields as a recipient would see them: the sample, else the field's own fallback, else the field as written. */
export function fillSamples(html: string, samples: Record<string, string>): string {
  return html.replace(FIELD, (whole, key: string, fallback: string | undefined) => samples[key] ?? (fallback !== undefined ? fallback.trim() : whole));
}

type Device = "desktop" | "mobile";

/** The email in a frame that cannot run scripts or reach the page: the html is a campaign's own, not ours. */
export function EmailPreview({ html, samples = {}, title = "Email preview" }: { html: string; samples?: Record<string, string>; title?: string }) {
  const [device, setDevice] = useState<Device>("desktop");
  if (!html.trim()) return <p className="text-sm text-muted-foreground">No content yet</p>;
  return (
    <div className="grid gap-2">
      <Tabs value={device} onValueChange={(v) => setDevice(v as Device)}>
        <TabsList>
          <TabsTrigger value="desktop" aria-label="Desktop width">
            Desktop
          </TabsTrigger>
          <TabsTrigger value="mobile" aria-label="Mobile width">
            Mobile
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <iframe
        title={title}
        data-device={device}
        srcDoc={fillSamples(html, samples)}
        sandbox=""
        // An email assumes a white canvas, in a dark theme too, so this is not a host token.
        style={{ backgroundColor: "white" }}
        className={`h-[60vh] min-h-[420px] resize-y overflow-auto rounded-(--ui-radius-card) border ${device === "mobile" ? "w-[375px] max-w-full" : "w-full"}`}
      />
    </div>
  );
}
