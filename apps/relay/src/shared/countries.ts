// What a workspace's country decides. Launch countries only; any other value gets the strictest rules.
// Retention days and the legal names are engineering defaults until counsel reviews them.
export const COUNTRIES = ["CA", "US", "IN", "AE"] as const;
export type CountryCode = (typeof COUNTRIES)[number];

export type CountryProfile = {
  code: CountryCode | "OTHER";
  name: string;
  currency: "CAD" | "USD" | "INR";
  tax: string;
  privacyLaws: string;
  // Opt-in: marketing needs a recorded yes. Opt-out: marketing is allowed until someone unsubscribes.
  marketing: "opt-in" | "opt-out";
  impliedConsentDays: number | null;
  retentionDays: number;
};

const PROFILES: Record<CountryCode | "OTHER", CountryProfile> = {
  CA: { code: "CA", name: "Canada", currency: "CAD", tax: "GST/HST", privacyLaws: "CASL and PIPEDA", marketing: "opt-in", impliedConsentDays: 730, retentionDays: 730 },
  US: { code: "US", name: "United States", currency: "USD", tax: "Sales tax", privacyLaws: "CAN-SPAM and state privacy laws", marketing: "opt-out", impliedConsentDays: null, retentionDays: 730 },
  IN: { code: "IN", name: "India", currency: "INR", tax: "GST", privacyLaws: "the DPDP Act", marketing: "opt-in", impliedConsentDays: null, retentionDays: 365 },
  AE: { code: "AE", name: "United Arab Emirates", currency: "USD", tax: "VAT", privacyLaws: "the UAE data protection law", marketing: "opt-in", impliedConsentDays: null, retentionDays: 365 },
  OTHER: { code: "OTHER", name: "Other", currency: "USD", tax: "None", privacyLaws: "local law", marketing: "opt-in", impliedConsentDays: null, retentionDays: 365 },
};

export const isCountry = (value: unknown): value is CountryCode => COUNTRIES.some((c) => c === value);

export function profileFor(country: string | null | undefined): CountryProfile {
  const code = (country ?? "").trim().toUpperCase();
  return isCountry(code) ? PROFILES[code] : PROFILES.OTHER;
}

const DAY_MS = 86_400_000;
const EXPRESS_SOURCES = ["express_optin", "event_signup"];
const ALL_SOURCES = [...EXPRESS_SOURCES, "purchase", "import_other"];
// Compared with consent_at: a purchase-sourced contact older than this is not mailed. Beyond any real timestamp means never valid.
const NEVER_VALID = Number.MAX_SAFE_INTEGER;

export type ConsentPolicy = { sources: string[]; purchaseCutoff: number };

// Which list consent sources may receive marketing, and how far back a purchase still counts. Opt-out countries (US) mail everyone
// until they unsubscribe; Canada keeps the 2-year implied-consent window; the rest accept only a recorded yes.
export function consentPolicy(country: string | null | undefined, now: number): ConsentPolicy {
  const p = profileFor(country);
  if (p.marketing === "opt-out") return { sources: ALL_SOURCES, purchaseCutoff: 0 };
  if (p.impliedConsentDays != null) return { sources: ALL_SOURCES, purchaseCutoff: now - p.impliedConsentDays * DAY_MS };
  return { sources: EXPRESS_SOURCES, purchaseCutoff: NEVER_VALID };
}

export const countryOptions = COUNTRIES.map((c) => ({ value: c, label: PROFILES[c].name }));
