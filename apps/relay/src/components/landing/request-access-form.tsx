import { Link } from "@tanstack/react-router";
import { Button } from "@foundry/ui/admin/button";
import { Textarea } from "@foundry/ui/admin/textarea";
import { type FormEvent, useState } from "react";
import { requestAccessFn } from "../../console/access.fns";
import { countryOptions, type CountryCode } from "../../shared/countries";
import { Quickstart } from "./site-header";
import { ChoiceField } from "../form/choice-field";
import { Field } from "../form/field";
import { FormActions, FormBody, FormError } from "../form/form-parts";
import { TextField } from "../form/text-field";
import { errorText } from "../lib/error-text";

const NEXT = ["You tell us", "We read it", "We reply", "You sign in"] as const;

/** The request as a card from the drawer. It only repeats what is in the fields, so screen readers skip it. */
function RequestCard({ company, email, useCase, filed }: { company: string; email: string; useCase: string; filed: boolean }) {
  return (
    <div className="filing" aria-hidden>
      <div className="card" data-front data-tone={filed ? "delivered" : "queued"} data-filed={filed || undefined}>
        <p className="tab">
          <span>{email || "you@yourcompany.com"}</span>
          <b>{filed ? "Received" : "Not sent yet"}</b>
        </p>
        <div className="body">
          <p className="subject">{company || "Your company"}</p>
          <p className="note">{useCase || "What you send, in your own words."}</p>
          <ol className="steps">
            {NEXT.map((step, i) => (
              <li key={step} data-tone={i === 0 ? (filed ? "delivered" : "queued") : undefined}>
                <strong>{step}</strong>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}

// On a phone the form is longer than the screen, so its last button sits far below where the confirmation starts.
const showConfirmation = (el: HTMLElement | null) => el?.scrollIntoView();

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
    // The browser marks the other empty fields itself; the country list is not a native input.
    if (!country) return setError("Choose the country you operate from.");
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

  const card = <RequestCard company={company} email={email} useCase={useCase} filed={sent} />;
  if (sent) {
    return (
      <>
        <div className="sent" role="status" ref={showConfirmation}>
          <h1>We have your request</h1>
          <p className="lead">
            Thank you, {name}. We read every request and reply to <strong className="font-medium break-words text-foreground">{email}</strong>. Once you are approved, sign in with that address.
          </p>
        </div>
        <div className="meanwhile">
          <h2>While you wait</h2>
          <p>The docs are open to everyone. The quickstart goes from an API key to a first message.</p>
          <Quickstart />
          <Link to="/" className="underline underline-offset-4">
            Back to the home page
          </Link>
        </div>
        {card}
      </>
    );
  }

  const missing = new Intl.ListFormat("en").format([!name && "name", !email && "email", !company && "company", !country && "country", !useCase && "what you will send"].filter((m) => m !== false));
  return (
    <>
    <div className="form">
    <FormBody onSubmit={submit} className="gap-4">
      <TextField id="ra-name" label="Your name" required maxLength={100} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
      <TextField id="ra-email" label="Work email" hint="We reply here, and it becomes your sign-in." type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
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
      <FormActions className="actions max-w-96">
        {!country && !pending ? (
          <p id="ra-missing" className="min-w-0 basis-full text-xs text-muted-foreground sm:basis-0 sm:flex-1">
            Still needed: {missing}.
          </p>
        ) : null}
        <Button type="submit" disabled={pending} aria-describedby={country ? undefined : "ra-missing"}>
          {pending ? "Sending" : "Send request"}
        </Button>
      </FormActions>
    </FormBody>
    </div>
    {card}
    </>
  );
}
