import { describe, expect, it } from "vitest";
import { afterSwitch } from "../src/components/lib/path";

describe("afterSwitch", () => {
  it("leaves a record page for its section list", () => {
    expect(afterSwitch("/apps/app_1", { appId: "app_1" })).toBe("/apps");
    expect(afterSwitch("/apps/app_1/webhooks/wh_1", { appId: "app_1", webhookId: "wh_1" })).toBe("/apps");
    expect(afterSwitch("/campaigns/templates/tpl_1", { templateId: "tpl_1" })).toBe("/campaigns");
  });

  it("stays on a page that names no record", () => {
    expect(afterSwitch("/settings/members", {})).toBe("/settings/members");
    expect(afterSwitch("/", {})).toBe("/");
  });
});
