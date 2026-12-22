import { describe, expect, it } from "vitest";
import { COUNTRIES, countryOptions, isCountry, profileFor } from "../shared/countries";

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
});
