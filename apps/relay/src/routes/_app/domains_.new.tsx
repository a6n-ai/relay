import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Collapse } from "@foundry/ui/admin/collapse";
import { Fieldset, FieldsetContent, FieldsetFooter } from "@foundry/ui/admin/fieldset";
import { showError, toast } from "@foundry/ui/admin/toast";
import { type FormEvent, useState } from "react";
import { SenderPreview } from "../../components/domains/sender-preview";
import { SetupStep, SetupSteps } from "../../components/domains/setup-steps";
import { PageDenied } from "../../components/page/page-denied";
import { ChoiceField } from "../../components/form/choice-field";
import { TextField } from "../../components/form/text-field";
import { FormActions } from "../../components/form/form-parts";
import { useCan } from "../../components/lib/use-can";
import { addDomainFn } from "../../console/domains.fns";
import { SES_REGIONS } from "../../shared/regions";
import { looksLikeDomain, normaliseDomainInput } from "../../components/lib/domain-input";
import { useSubmit } from "../../components/lib/use-submit";
import { type Crumb, PageHeader } from "../../components/shell/page-header";

export const Route = createFileRoute("/_app/domains_/new")({
  component: AddDomainPage,
});

const crumbs: Crumb[] = [{ label: "Domains", to: "/domains" }, { label: "Add domain" }];
const BAD_DOMAIN = "Enter a domain like example.com, without https:// or a path.";
// Relay uses this name by itself, or another when it is taken, so a name is only sent when someone picks their own.
const DEFAULT_BOUNCE = "send";

function AddDomainPage() {
  const { shell } = Route.useRouteContext();
  const canWrite = useCan({ sending: ["write"] });
  const navigate = useNavigate();
  const [domain, setDomain] = useState("");
  const [region, setRegion] = useState("default");
  const [bounceName, setBounceName] = useState(DEFAULT_BOUNCE);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const { pending, run } = useSubmit();

  if (!canWrite) {
    return <PageDenied crumbs={crumbs} />;
  }

  const clean = normaliseDomainInput(domain);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setDomain(clean);
    if (!looksLikeDomain(clean)) {
      setFieldError(BAD_DOMAIN);
      showError(BAD_DOMAIN);
      return;
    }
    const bounce = bounceName.trim().toLowerCase();
    let id = "";
    let bounceRefused: boolean | undefined;
    await run(async () => {
      ({ id, bounceRefused } = await addDomainFn({
        data: {
          domain: clean,
          ...(region === "default" ? {} : { sesRegion: region }),
          ...(bounce && bounce !== DEFAULT_BOUNCE ? { bounceName: bounce } : {}),
        },
      }));
    }, "Could not add the domain.", {
      success: "Domain added",
      description: "Now add its DNS records.",
      invalidate: false,
      after: () => {
        if (bounceRefused) showWarning();
        return navigate({ to: "/domains/$domainId", params: { domainId: id } });
      },
    });
  }

  return (
    <>
      <PageHeader crumbs={crumbs} description="Use a domain you own to send from your own addresses." />
      <div className="px-4 pt-2 pb-8">
        <SetupSteps>
          <SetupStep state="current" title="Domain" description="The domain your mail is sent from.">
            <div className="grid gap-8 lg:grid-cols-[minmax(0,40rem)_minmax(0,24rem)]">
              <form onSubmit={submit} className="min-w-0">
                <Fieldset>
                  <FieldsetContent>
                    <div className="grid gap-4">
                      <TextField
                        id="domain-name"
                        label="Name"
                        error={fieldError}
                        onClearError={() => setFieldError(null)}
                        autoFocus
                        required
                        inputMode="url"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="example.com"
                        value={domain}
                        onChange={(e) => setDomain(e.target.value)}
                        onBlur={() => {
                          setDomain(clean);
                          setFieldError(clean && !looksLikeDomain(clean) ? BAD_DOMAIN : null);
                        }}
                      />
                      <Collapse size="small" title="Advanced options" className="border-b-0">
                        <div className="grid gap-4">
                          {shell.platformAdmin ? (
                            <ChoiceField
                              id="domain-region"
                              label="Region"
                              value={region}
                              onChange={setRegion}
                              options={[{ value: "default", label: "Workspace default" }, ...SES_REGIONS.map((r) => ({ value: r.id, label: r.label }))]}
                            />
                          ) : null}
                          <TextField
                            id="domain-bounce"
                            label="Bounce address"
                            hint="Where mail that could not be delivered comes back to."
                            suffix={`.${looksLikeDomain(clean) ? clean : "example.com"}`}
                            maxLength={63}
                            autoCapitalize="none"
                            spellCheck={false}
                            placeholder={DEFAULT_BOUNCE}
                            value={bounceName}
                            onChange={(e) => setBounceName(e.target.value)}
                          />
                        </div>
                      </Collapse>
                    </div>
                  </FieldsetContent>
                  <FieldsetFooter>
                    <div className="grid w-full gap-2">
                      <FormActions
                        onCancel={() => void navigate({ to: "/domains", search: { q: undefined, status: undefined } })}
                        submitLabel="Add domain"
                        pending={pending}
                        pendingLabel="Adding…"
                        disabled={!domain.trim()}
                        disabledReason="Enter a domain first."
                      />
                    </div>
                  </FieldsetFooter>
                </Fieldset>
              </form>
              <SenderPreview domain={clean} />
            </div>
          </SetupStep>
          <SetupStep state="next" title="DNS records" description="Relay shows the records to add once the domain is added." />
          <SetupStep state="next" title="Ready to send" />
        </SetupSteps>
      </div>
    </>
  );
}

const showWarning = () => toast("The bounce address was not set", { description: "Mail still goes out. Set it again on this page." });
