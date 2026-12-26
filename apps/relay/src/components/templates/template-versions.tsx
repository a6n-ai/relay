import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { ResponsiveDialog } from "@foundry/ui/admin/responsive-dialog";
import { toast } from "@foundry/ui/admin/toast";
import { useState } from "react";
import { fetchTemplateVersions } from "../../console/templates.fns";
import { FormError } from "../form/form-parts";
import { errorText } from "../lib/error-text";
import { formatWhen } from "../lib/format-date";
import { useLoad } from "../lib/use-load";

type Version = NonNullable<Awaited<ReturnType<typeof fetchTemplateVersions>>>[number];

const REASON: Record<Version["reason"], string> = {
  published: "Published",
  session: "Before editing",
  conversion: "Before switching editor",
  restore: "Before restoring",
  replaced: "Replaced",
};

export function TemplateVersions({ templateId, open, onClose, restore }: { templateId: string; open: boolean; onClose: () => void; restore: (versionId: string) => Promise<void> }) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useLoad(open ? () => fetchTemplateVersions({ data: { id: templateId } }) : null, [open, templateId], {
    onData: (rows) => {
      setError(null);
      setVersions(rows ?? []);
    },
    onError: setError,
    fallback: "Could not load the version history.",
  });

  async function pick(version: Version) {
    setBusy(true);
    try {
      await restore(version.id);
      toast.success("Version restored as a draft");
      onClose();
    } catch (err) {
      setError(errorText(err, "Could not restore this version."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ResponsiveDialog open={open} onOpenChange={(next) => !next && onClose()} title="Version history" description="Restoring makes a draft. The live email stays the same until you publish.">
      <FormError message={error} />
      {versions === null && !error ? <p role="status" className="text-muted-foreground text-sm">Loading versions…</p> : null}
      {versions?.length === 0 ? <p className="text-muted-foreground text-sm">No versions yet. One is saved each time you publish.</p> : null}
      <ul className="max-h-[60dvh] divide-y overflow-y-auto">
        {versions?.map((v) => (
          <li key={v.id} className="flex items-center gap-3 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <p className="truncate">{v.subject || "No subject"}</p>
              <p className="text-muted-foreground">
                {REASON[v.reason]} · {formatWhen(v.createdAt)}
              </p>
            </div>
            {v.live ? <Badge variant="secondary">Live</Badge> : null}
            <Button variant="secondary" disabled={busy} aria-label={`Restore the version from ${formatWhen(v.createdAt)}`} onClick={() => void pick(v)}>
              Restore
            </Button>
          </li>
        ))}
      </ul>
    </ResponsiveDialog>
  );
}
