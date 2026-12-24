import { Link } from "@tanstack/react-router";
import { Textarea } from "@foundry/ui/admin/textarea";
import { type FormEvent, useState } from "react";
import { requestAccessFn } from "../../console/access.fns";
import { countryOptions, type CountryCode } from "../../shared/countries";
import { ChoiceField } from "../form/choice-field";
import { Field } from "../form/field";
import { FormActions, FormBody, FormError } from "../form/form-parts";
import { TextField } from "../form/text-field";
import { errorText } from "../lib/error-text";

export function RequestAccessForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [country, setCountry] = useState("");
  const [useCase, setUseCase] = useState("");
  const [website, setWebsite] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await requestAccessFn({ data: { name, email, company, country: country as CountryCode, useCase, website } });
      setSent(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <div className="grid max-w-96 gap-3" role="status">
        <h2 className="text-title-3 font-semibold tracking-tight">Request received</h2>
        <p className="text-muted-foreground">
          Thank you. We read every request and reply by email. Once you are approved you can sign in with this address.
        </p>
        <Link to="/" className="text-sm text-muted-foreground hover:text-foreground">
          Back to the home page
        </Link>
      </div>
    );
  }

  return (
    <FormBody onSubmit={submit} className="gap-4">
      <TextField id="ra-name" label="Your name" required maxLength={100} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
      <TextField id="ra-email" label="Work email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <TextField id="ra-company" label="Company" required maxLength={120} autoComplete="organization" value={company} onChange={(e) => setCompany(e.target.value)} />
      <ChoiceField id="ra-country" label="Country you operate from" value={country} onChange={setCountry} options={countryOptions} />
      <Field id="ra-use" className="max-w-96" label="What will you send?" hint="For example order receipts, sign-in codes or a monthly newsletter, and roughly how many a month.">
        <Textarea id="ra-use" required rows={4} maxLength={1000} value={useCase} onChange={(e) => setUseCase(e.target.value)} />
      </Field>
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="ra-website">Website</label>
        <input id="ra-website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>
      <FormError message={error} />
      <FormActions className="max-w-96 justify-start" submitLabel="Request access" pending={pending} pendingLabel="Sending" disabled={!country} disabledReason="Choose your country." />
    </FormBody>
  );
}
