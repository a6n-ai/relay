import { describe, expect, it } from "vitest";
import { CAMPAIGN_VARIABLES, findUnknownVariables, variableTokens } from "./variables";

describe("variables", () => {
  it("finds tokens with positions, including fallbacks", () => {
    expect(variableTokens("Hi {{contact.first_name|there}}!")).toEqual([{ key: "contact.first_name", from: 3, to: 31 }]);
  });
  it("lists unknown keys once, in order", () => {
    expect(findUnknownVariables("{{a.b}} {{contact.name}} {{a.b}} {{c}}", CAMPAIGN_VARIABLES)).toEqual(["a.b", "c"]);
  });
});
