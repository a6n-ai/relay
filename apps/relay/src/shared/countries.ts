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

export const countryOptions = COUNTRIES.map((c) => ({ value: c, label: PROFILES[c].name }));
