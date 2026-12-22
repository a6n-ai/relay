import { describe, expect, it } from "vitest";
import { COUNTRIES, consentPolicy, countryOptions, isCountry, profileFor } from "../shared/countries";

describe("countries", () => {
  it("knows the four launch countries and nothing else", () => {
    expect(COUNTRIES).toEqual(["CA", "US", "IN", "AE"]);
    expect(isCountry("AE")).toBe(true);
    expect(isCountry("GB")).toBe(false);
    expect(countryOptions.map((o) => o.label)).toEqual(["Canada", "United States", "India", "United Arab Emirates"]);
  });

  it("bills in CAD, USD and INR", () => {
    expect(COUNTRIES.map((c) => profileFor(c).currency)).toEqual(["CAD", "USD", "INR", "USD"]);
  });

  it("asks for opt-in everywhere except the United States", () => {
    expect(COUNTRIES.filter((c) => profileFor(c).marketing === "opt-out")).toEqual(["US"]);
    expect(profileFor("CA").impliedConsentDays).toBe(730);
  });

  it("falls back to the strictest rules for a missing or unknown country, and ignores case", () => {
    for (const unknown of [null, undefined, "", "XX", "GB"]) expect(profileFor(unknown)).toMatchObject({ code: "OTHER", marketing: "opt-in", impliedConsentDays: null });
    expect(profileFor(" ae ").code).toBe("AE");
  });

  it("sets the consent policy per country", () => {
    const now = 1_000_000_000_000;
    expect(consentPolicy("CA", now)).toMatchObject({ purchaseCutoff: now - 730 * 86_400_000 });
    expect(consentPolicy("CA", now).sources).toContain("import_other");
    expect(consentPolicy("US", now).purchaseCutoff).toBe(0);
    for (const c of ["IN", "AE", "XX", null]) expect(consentPolicy(c, now)).toEqual({ sources: ["express_optin", "event_signup"], purchaseCutoff: Number.MAX_SAFE_INTEGER });
  });
});
