import { describe, expect, it } from "vitest";
import { sectionTabs } from "../src/components/shell/nav";
import { grantsFor } from "../src/shared/permissions";
import { pageOf } from "./shell-pages";

const grants = grantsFor(["owner"]);
const at = (path: string, search: Record<string, unknown> = {}) => sectionTabs(grants, path, search, pageOf);

describe("sectionTabs keeps the section sidebar on pages below a tab", () => {
  it("lists the settings tabs on a team page and marks Teams", () => {
    const section = at("/settings/teams/tm_1");
    expect(section?.id).toBe("settings");
    expect(section?.active).toBe("teams");
  });

  it.each([
    ["/campaigns/cmp_1", "campaigns", "campaigns"],
    ["/campaigns/automations/aut_1", "campaigns", "automations"],
    ["/templates/tpl_1", "templates", "email-templates"],
    ["/templates/whatsapp/new", "templates", "whatsapp-templates"],
  ])("%s stays in its section", (path, id, active) => {
    expect(at(path)).toMatchObject({ id, active });
  });

  it("still marks the exact tab pages as before", () => {
    expect(at("/settings")?.active).toBe("general");
    expect(at("/settings/members")?.active).toBe("members");
  });

  it("does not drill in on pages that belong to no section", () => {
    expect(at("/")).toBeNull();
    expect(at("/numbers/num_1")).toBeNull();
    expect(at("/domains/addresses/adr_1")).toBeNull();
  });
});

describe("SwitchSplash", () => {
  it("names the workspace being opened and announces itself politely", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const { SwitchSplash } = await import("../src/components/shell/switch-splash");
    const html = renderToStaticMarkup(createElement(SwitchSplash, { name: "TiffinGrab" }));
    expect(html).toContain(">TiffinGrab<");
    expect(html).toContain("Switching workspace");
    expect(html).toContain('aria-live="polite"');
  });
});
