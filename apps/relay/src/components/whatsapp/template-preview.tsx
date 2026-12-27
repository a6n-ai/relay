import { Badge } from "@foundry/ui/admin/badge";
import FileText from "lucide-react/icons/file-text";
import ImageIcon from "lucide-react/icons/image";
import Video from "lucide-react/icons/video";
import { fillText, type MediaHeader, type TemplateParts, templateStatusLabel } from "../../shared/whatsapp-template";
import { HEADER_LABEL } from "./header-file-field";

const TONE = {
  APPROVED: "success", PENDING: "info", IN_APPEAL: "info", PAUSED: "warning", REJECTED: "danger", DISABLED: "danger",
} as const;

export function TemplateStatus({ status }: { status: string }) {
  return <Badge variant={TONE[status as keyof typeof TONE] ?? "neutral"}>{templateStatusLabel(status)}</Badge>;
}

const ICON = { image: ImageIcon, video: Video, document: FileText };

export type TemplateLook = { header: string | { kind: MediaHeader } | null; body: string; footer: string | null; buttons: string[] };

export const filledLook = (parts: TemplateParts, header: string, values: string[]): TemplateLook => ({
  header: parts.header?.kind === "text" ? fillText(parts.header.text, parts.header.names, [header]) : parts.header ? { kind: parts.header.kind } : null,
  body: fillText(parts.body, parts.bodyNames, values),
  footer: parts.footer,
  buttons: parts.buttons.map((b) => b.text),
});

// What the customer sees.
export function TemplatePreview({ look }: { look: TemplateLook }) {
  const media = look.header && typeof look.header === "object" ? look.header.kind : null;
  const Icon = media && ICON[media];
  return (
    <section aria-label="Preview" className="grid gap-1.5 rounded-md border border-border bg-muted p-4">
      <div className="grid max-w-[22rem] gap-2 rounded-xl bg-background px-3.5 py-2.5 text-sm wrap-anywhere">
        {media && Icon ? (
          <p className="flex items-center justify-center gap-2 rounded-md bg-muted py-6 text-xs text-muted-foreground">
            <Icon className="size-4" aria-hidden />
            {HEADER_LABEL[media]}
          </p>
        ) : null}
        {typeof look.header === "string" && look.header ? <p className="font-semibold">{look.header}</p> : null}
        <p className="whitespace-pre-wrap">{look.body || "Your message shows here."}</p>
        {look.footer ? <p className="text-xs text-muted-foreground">{look.footer}</p> : null}
      </div>
      {look.buttons.map((text, i) => (
        <p key={i} className="max-w-[22rem] truncate rounded-xl bg-background px-3.5 py-2 text-center text-sm font-medium">
          {text || "Button"}
        </p>
      ))}
    </section>
  );
}
