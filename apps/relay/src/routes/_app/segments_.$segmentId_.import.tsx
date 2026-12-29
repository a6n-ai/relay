import { Button } from "../../components/kit/button";
import { FileUpload, FileUploadDropzone, FileUploadTrigger } from "@foundry/ui/file-upload";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { consentHint } from "../../components/segments/consent-labels";
import { PageDenied } from "../../components/page/page-denied";
import { CreatePage, FormSection } from "../../components/page/create-page";
import { FormActions, FormPanel } from "../../components/form/form-parts";
import { SettingsCard } from "../../components/page/settings-card";
import { AgreedField } from "../../components/contacts/agreed-field";
import { FormSkeleton } from "../../components/page/page-skeleton";
import { PageHeader } from "../../components/shell/page-header";
import { useCan } from "../../components/lib/use-can";
import { fetchSegmentApp, fetchSegments, importCsvFn } from "../../console/segments.fns";
import { CSV_IMPORT_MAX_BYTES } from "../../shared/limits";
import { str } from "../../components/lib/route-search";
import { Description, DescriptionList } from "../../components/kit/description";
import { useSubmit } from "../../components/lib/use-submit";
import type { Crumb } from "../../components/shell/page-header";
import { showError } from "../../components/kit/toast";


export const Route = createFileRoute("/_app/segments_/$segmentId_/import")({
  validateSearch: (search: Record<string, unknown>): { appId?: string } => ({
    appId: str(search.appId),
  }),
  loaderDeps: ({ search }) => ({ appId: search.appId }),
  loader: async ({ deps, params }) => {
    if (!deps.appId) {
      const appId = await fetchSegmentApp({ data: { segmentId: params.segmentId } });
      if (typeof appId === "string") throw redirect({ to: "/segments/$segmentId/import", params, search: { appId } });
    }
    const segments = deps.appId ? await fetchSegments({ data: { appId: deps.appId } }) : [];
    if (!segments) return null;
    return { segment: "missing" in segments ? undefined : segments.find((l) => l.id === params.segmentId) };
  },
  pendingComponent: () => <FormSkeleton crumbs={[{ label: "Segments", to: "/segments" }, { label: "Import contacts" }]} fields={2} />,
  component: ImportPage,
});

type Result = NonNullable<Awaited<ReturnType<typeof importCsvFn>>>;

function ImportPage() {
  const page = Route.useLoaderData();
  const { appId } = Route.useSearch();
  const { segmentId } = Route.useParams();
  const canImport = useCan({ segment: ["import"] });
  const navigate = useNavigate();
  const [files, setFiles] = useState<File[]>([]);
  const [whatsappAgreed, setWhatsappAgreed] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const { pending, run } = useSubmit();
  const segmentsCrumb: Crumb = { label: "Segments", to: "/segments", search: { appId } };
  const back = () => void navigate({ to: "/segments/$segmentId", params: { segmentId }, search: { appId } });

  if (!page || !canImport) {
    return <PageDenied crumbs={[segmentsCrumb, { label: "Import contacts" }]} />;
  }
  const { segment } = page;
  if (!segment) {
    return <PageDenied crumbs={[segmentsCrumb, { label: "Import contacts" }]} reason="not-found" label="Segment not found" />;
  }
  const crumbs: Crumb[] = [segmentsCrumb, { label: segment.name, to: "/segments/$segmentId", params: { segmentId }, search: { appId } }, { label: "Import contacts" }];

  async function submit(event: FormEvent) {
    event.preventDefault();
    const file = files[0];
    if (!file) return;
    await run(async () => {
      const counts = await importCsvFn({ data: { segmentId, csv: await file.text(), whatsappAgreed } });
      if (counts) setResult(counts);
      else showError("Could not import this file.");
    }, "Could not import this file.");
  }

  if (result) {
    const rows: [string, number, string?][] = [
      ["Added", result.added],
      ["Already on the segment", result.existing, "Missing details, such as a phone number, were filled in."],
      ["Suppressed", result.suppressed, "On your suppression list, so not added."],
      ["Doesn't match", result.conflicts, "The email and phone belong to different contacts, or a contact has another number saved."],
      ["Invalid", result.invalid, "Rows without a valid email or phone, or with a wrong date. Phone numbers need + and the country code."],
      ["Duplicates", result.duplicates, "The same email or phone more than once in the file."],
    ];
    return (
      <>
        <PageHeader crumbs={crumbs} description="Import finished." />
        <FormPanel className="pt-2">
          <SettingsCard
            title="Result"
            action={
              <Button render={<Link to="/segments/$segmentId" params={{ segmentId }} search={{ appId }} />}>Back to segment</Button>
            }
          >
            <DescriptionList columns={2}>
              {rows.filter(([label, n]) => n > 0 || label === "Added").map(([label, n, note]) => (
                <Description
                  key={label}
                  title={label}
                  content={
                    <>
                      <span className="tabular-nums">{n}</span>
                      {note ? <span className="block text-xs text-muted-foreground">{note}</span> : null}
                    </>
                  }
                />
              ))}
            </DescriptionList>
          </SettingsCard>
        </FormPanel>
      </>
    );
  }

  return (
    <CreatePage
      crumbs={crumbs}
      description={`Add people to ${segment.name} from a CSV file.`}
      onSubmit={submit}
      actions={
        <FormActions
          onCancel={back}
          submitLabel="Import contacts"
          pending={pending}
          pendingLabel="Importing…"
          disabled={files.length === 0}
          disabledReason="Choose a CSV file first."
        />
      }
    >
      <FormSection title="CSV file" description="Needs an email or phone column. Optional: first_name, last_name, name, consent_at, whatsapp_consent_at.">
        <FileUpload
          accept=".csv,text/csv"
          maxFiles={1}
          maxSize={CSV_IMPORT_MAX_BYTES}
          value={files}
          onValueChange={(next) => {
            setFiles(next);
          }}
          onFileReject={(_, message) => showError(message)}
          label="CSV file"
        >
          <FileUploadDropzone className="gap-2 text-sm text-muted-foreground">
            <span>Drop a .csv file here, up to 2 MB</span>
            <FileUploadTrigger>Choose file</FileUploadTrigger>
          </FileUploadDropzone>
        </FileUpload>
        <p className="text-xs text-muted-foreground">{consentHint(segment.consentSource)}</p>
        <AgreedField checked={whatsappAgreed} onChange={setWhatsappAgreed} label="Everyone with a phone number in this file agreed to WhatsApp messages" />
      </FormSection>
    </CreatePage>
  );
}
