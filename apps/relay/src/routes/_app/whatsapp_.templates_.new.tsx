import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Label } from "@foundry/ui/admin/label";
import { Textarea } from "@foundry/ui/admin/textarea";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import X from "lucide-react/icons/x";
import { type FormEvent, useState } from "react";
import { ChoiceField } from "../../components/form/choice-field";
import { Field } from "../../components/form/field";
import { FormActions, FormError } from "../../components/form/form-parts";
import { TextField } from "../../components/form/text-field";
import { useCan } from "../../components/lib/use-can";
import { useSubmit } from "../../components/lib/use-submit";
import { CreatePage, FormSection } from "../../components/page/create-page";
import { IconAction } from "../../components/page/icon-action";
import { PageDenied } from "../../components/page/page-denied";
import type { Crumb } from "../../components/shell/page-header";
import { HeaderFileField } from "../../components/whatsapp/header-file-field";
import { type TemplateLook, TemplatePreview } from "../../components/whatsapp/template-preview";
import { uploadSampleFile } from "../../components/whatsapp/upload-file";
import { createWhatsAppTemplateFn, fetchWhatsAppTemplates } from "../../console/whatsapp.fns";
import {
  fillText, type MediaHeader, placeholders, TEMPLATE_LANGUAGES, TEMPLATE_LIMITS, type TemplateButtonInput, templateProblem, type UtilityTemplateInput,
} from "../../shared/whatsapp-template";

export const Route = createFileRoute("/_app/whatsapp_/templates_/new")({
  loader: () => fetchWhatsAppTemplates({ data: {} }),
  component: NewTemplatePage,
});

const crumbs: Crumb[] = [{ label: "WhatsApp templates", to: "/whatsapp/templates" }, { label: "New template" }];

type Kind = "UTILITY" | "AUTHENTICATION";
type HeaderKind = "none" | "text" | MediaHeader;
type ButtonType = TemplateButtonInput["type"];
type ButtonDraft = { id: number; type: ButtonType; text: string; target: string; sample: string };

const HEADERS: { value: HeaderKind; label: string }[] = [
  { value: "none", label: "No header" }, { value: "text", label: "Text" }, { value: "image", label: "Photo" }, { value: "video", label: "Video" }, { value: "document", label: "Document" },
];
const BUTTONS: { value: ButtonType; label: string }[] = [
  { value: "QUICK_REPLY", label: "Quick reply" }, { value: "URL", label: "Open a link" }, { value: "PHONE_NUMBER", label: "Call a number" },
];
const PHONE = /^\+[1-9]\d{6,14}$/;
const PACKAGE = /^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/;
const HASH = /^[A-Za-z0-9+/=]{11}$/;

function buttonInput(b: ButtonDraft): TemplateButtonInput {
  const text = b.text.trim();
  if (b.type === "URL") return { type: b.type, text, url: b.target.trim(), sample: placeholders(b.target).length > 0 ? b.sample.trim() : undefined };
  return b.type === "PHONE_NUMBER" ? { type: b.type, text, phone: b.target.replace(/[\s()-]/g, "") } : { type: b.type, text };
}

function NewTemplatePage() {
  const page = Route.useLoaderData();
  const canManage = useCan({ whatsapp: ["manage"] });
  const navigate = useNavigate();
  const accounts = page?.accounts ?? [];
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [kind, setKind] = useState<Kind>("UTILITY");
  const [name, setName] = useState("");
  const [language, setLanguage] = useState("en");
  const [headerKind, setHeaderKind] = useState<HeaderKind>("none");
  const [headerText, setHeaderText] = useState("");
  const [headerSample, setHeaderSample] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [body, setBody] = useState("");
  // By variable, so a sample stays with its variable while the message is edited.
  const [samples, setSamples] = useState<Record<string, string>>({});
  const [footer, setFooter] = useState("");
  const [buttons, setButtons] = useState<ButtonDraft[]>([]);
  const [nextId, setNextId] = useState(1);
  const [securityLine, setSecurityLine] = useState(true);
  const [minutes, setMinutes] = useState("10");
  const [packageName, setPackageName] = useState("");
  const [signatureHash, setSignatureHash] = useState("");
  const { pending, error, run } = useSubmit();

  if (!canManage || !page) return <PageDenied crumbs={crumbs} />;
  if (accounts.length === 0) return <PageDenied crumbs={crumbs} reason="not-found" label="WhatsApp number" />;

  const names = placeholders(body);
  const headerNames = headerKind === "text" ? placeholders(headerText) : [];
  const expires = Number(minutes);
  // The file is uploaded on submit, so a chosen one stands in for its handle until then.
  const utility = (handle: string): UtilityTemplateInput => ({
    category: "UTILITY",
    header:
      headerKind === "none"
        ? null
        : headerKind === "text"
          ? { kind: "text", text: headerText.trim(), sample: headerNames.length > 0 ? headerSample.trim() : undefined }
          : { kind: headerKind, handle },
    body: body.trim(),
    samples: names.map((n) => (samples[n] ?? "").trim()),
    footer: footer.trim() || undefined,
    buttons: buttons.map(buttonInput),
  });

  function problem(): string | null {
    if (!name) return "Enter a name first.";
    if (kind === "UTILITY") {
      if (buttons.some((b) => b.type === "PHONE_NUMBER" && !PHONE.test(b.target.replace(/[\s()-]/g, "")))) return "Write the phone number with its country code, such as +65 8000 0001.";
      return templateProblem(utility(file ? "chosen" : ""));
    }
    if (minutes && !(Number.isInteger(expires) && expires >= 1 && expires <= 90)) return "A code can last 1 to 90 minutes.";
    if (!packageName && !signatureHash) return null;
    return PACKAGE.test(packageName) && HASH.test(signatureHash) ? null : "Give both the Android package name and its 11-character app hash.";
  }
  const wrong = problem();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (wrong) return;
    await run(
      async () => {
        const common = { accountId, name, language };
        if (kind === "AUTHENTICATION") {
          const oneTap = packageName ? { packageName, signatureHash } : undefined;
          return createWhatsAppTemplateFn({ data: { ...common, category: kind, securityLine, expiresInMinutes: minutes ? expires : undefined, oneTap } });
        }
        const media = headerKind !== "none" && headerKind !== "text";
        const handle = media && file ? (await uploadSampleFile(accountId, file)).handle : "";
        return createWhatsAppTemplateFn({ data: { ...common, ...utility(handle) } });
      },
      "Could not create this template.",
      { success: "Template sent to Meta for review", description: name, invalidate: false, after: () => navigate({ to: "/whatsapp/templates" }) },
    );
  }

  const change = (id: number, next: Partial<ButtonDraft>) => setButtons((list) => list.map((b) => (b.id === id ? { ...b, ...next } : b)));
  const values = names.map((n) => samples[n] ?? "");
  const look: TemplateLook =
    kind === "AUTHENTICATION"
      ? {
          header: null,
          body: `123456 is your verification code.${securityLine ? " For your security, do not share this code." : ""}`,
          footer: minutes ? `This code expires in ${minutes} minutes.` : null,
          buttons: [packageName ? "Autofill" : "Copy code"],
        }
      : {
          header: headerKind === "none" ? null : headerKind === "text" ? fillText(headerText, headerNames, [headerSample]) : { kind: headerKind },
          body: fillText(body, names, values),
          footer: footer || null,
          buttons: buttons.map((b) => b.text),
        };

  return (
    <CreatePage
      crumbs={crumbs}
      description="Meta reviews every template, usually within a day."
      onSubmit={submit}
      actions={
        <>
          <FormError message={error} />
          <FormActions
            onCancel={() => void navigate({ to: "/whatsapp/templates" })}
            submitLabel="Create template"
            pending={pending}
            pendingLabel="Creating…"
            disabled={wrong !== null}
            disabledReason={wrong ?? undefined}
          />
        </>
      }
    >
      <FormSection title="Details">
        {accounts.length > 1 ? (
          <ChoiceField id="template-account" label="Numbers" value={accountId} onChange={setAccountId} options={accounts.map((a) => ({ value: a.id, label: a.phones.join(", ") }))} />
        ) : null}
        <ChoiceField
          id="template-kind"
          label="Kind"
          hint="Offers and promotions are marketing, which Relay cannot send on WhatsApp yet."
          value={kind}
          onChange={(v) => setKind(v as Kind)}
          options={[
            { value: "UTILITY", label: "Update", description: "News about an order, booking or account" },
            { value: "AUTHENTICATION", label: "Login code", description: "A one-time code. Meta writes the text" },
          ]}
        />
        <TextField
          id="template-name"
          label="Name"
          hint="Only your team and your apps see it."
          required
          maxLength={512}
          placeholder="order_shipped"
          value={name}
          onChange={(e) => setName(e.target.value.toLowerCase().replace(/[\s-]+/g, "_").replace(/[^a-z0-9_]/g, ""))}
        />
        <ChoiceField id="template-language" label="Language" value={language} onChange={setLanguage} options={TEMPLATE_LANGUAGES.map(([value, label]) => ({ value, label }))} />
      </FormSection>

      {kind === "UTILITY" ? (
        <>
          <FormSection title="Message" description="Write {{1}}, {{2}} and so on where a value changes for each customer.">
            <ChoiceField
              id="template-header-kind"
              label="Header"
              value={headerKind}
              onChange={(v) => {
                setHeaderKind(v as HeaderKind);
                setFile(null);
              }}
              options={HEADERS}
            />
            {headerKind === "text" ? <TextField id="template-header" label="Header text" maxLength={TEMPLATE_LIMITS.header} value={headerText} onChange={(e) => setHeaderText(e.target.value)} /> : null}
            {headerNames.length > 0 ? <TextField id="template-header-sample" label="Sample for the header" maxLength={TEMPLATE_LIMITS.header} value={headerSample} onChange={(e) => setHeaderSample(e.target.value)} /> : null}
            {headerKind !== "none" && headerKind !== "text" ? (
              <HeaderFileField id="template-sample-file" kind={headerKind} hint="A sample for Meta's review. You choose the real file when you send." file={file} onChange={setFile} disabled={pending} />
            ) : null}
            <Field id="template-body" label="Message">
              <Textarea id="template-body" rows={5} maxLength={TEMPLATE_LIMITS.body} placeholder="Hi {{1}}, your order {{2}} is on its way." value={body} onChange={(e) => setBody(e.target.value)} />
            </Field>
            {names.map((n) => (
              <TextField key={n} id={`template-sample-${n}`} label={`Sample for {{${n}}}`} maxLength={TEMPLATE_LIMITS.body} value={samples[n] ?? ""} onChange={(e) => setSamples((prev) => ({ ...prev, [n]: e.target.value }))} />
            ))}
            <TextField id="template-footer" label="Footer (optional)" maxLength={TEMPLATE_LIMITS.footer} value={footer} onChange={(e) => setFooter(e.target.value)} />
          </FormSection>
          <FormSection title="Buttons" description="Optional. Up to 10, with at most 2 links and 1 call.">
            {buttons.map((b, i) => (
              <div key={b.id} role="group" aria-label={`Button ${i + 1}`} className="flex items-start gap-2">
                <div className="grid min-w-0 flex-1 gap-3">
                  <ChoiceField id={`button-type-${b.id}`} label="Action" value={b.type} onChange={(v) => change(b.id, { type: v as ButtonType, target: "", sample: "" })} options={BUTTONS} />
                  <TextField id={`button-text-${b.id}`} label="Button text" maxLength={TEMPLATE_LIMITS.button} value={b.text} onChange={(e) => change(b.id, { text: e.target.value })} />
                  {b.type === "URL" ? (
                    <TextField id={`button-url-${b.id}`} label="Link" hint="End it with {{1}} if a part changes for each customer." maxLength={TEMPLATE_LIMITS.url} placeholder="https://" value={b.target} onChange={(e) => change(b.id, { target: e.target.value })} />
                  ) : null}
                  {b.type === "URL" && placeholders(b.target).length > 0 ? (
                    <TextField id={`button-sample-${b.id}`} label="Sample for the link" maxLength={TEMPLATE_LIMITS.url} value={b.sample} onChange={(e) => change(b.id, { sample: e.target.value })} />
                  ) : null}
                  {b.type === "PHONE_NUMBER" ? <TextField id={`button-phone-${b.id}`} label="Phone number" type="tel" placeholder="+65 8000 0001" value={b.target} onChange={(e) => change(b.id, { target: e.target.value })} /> : null}
                </div>
                <IconAction icon={X} label={`Remove button ${i + 1}`} onSelect={() => setButtons((list) => list.filter((x) => x.id !== b.id))} />
              </div>
            ))}
            {buttons.length < TEMPLATE_LIMITS.buttons ? (
              <Button
                type="button"
                variant="outline"
                className="w-fit"
                onClick={() => {
                  setButtons((list) => [...list, { id: nextId, type: "QUICK_REPLY", text: "", target: "", sample: "" }]);
                  setNextId((n) => n + 1);
                }}
              >
                Add button
              </Button>
            ) : null}
          </FormSection>
        </>
      ) : (
        <FormSection title="Login code" description="Your app sends the code. Relay forgets it as soon as it is sent.">
          <Label className="flex items-center gap-2 font-normal">
            <Checkbox checked={securityLine} onCheckedChange={(on) => setSecurityLine(on === true)} />
            Tell customers not to share the code
          </Label>
          <TextField id="template-minutes" label="Minutes the code lasts (optional)" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value.trim())} />
          <TextField id="template-package" label="Android package name (optional)" hint="Fills in the code for customers who have your Android app." placeholder="com.example.shop" value={packageName} onChange={(e) => setPackageName(e.target.value.trim())} />
          <TextField id="template-hash" label="Android app hash (optional)" maxLength={11} value={signatureHash} onChange={(e) => setSignatureHash(e.target.value.trim())} />
        </FormSection>
      )}

      <FormSection title="Preview">
        <TemplatePreview look={look} />
      </FormSection>
    </CreatePage>
  );
}
