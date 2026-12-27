import { describe, expect, it } from "vitest";
import { allows, grantsFor } from "../src/shared/permissions";
import { pageOf } from "./shell-pages";
import { activeNav, createItems, sectionTabs, visibleNav } from "../src/components/shell/nav";

const ids = (groups: ReturnType<typeof visibleNav>) => groups.map((g) => g.id);

describe("visibleNav", () => {
  it("shows a platform admin with no workspace only Admin", () => {
    expect(visibleNav(grantsFor([]), true, false, pageOf).flatMap((g) => g.items.map((i) => i.id))).toEqual(["admin"]);
  });

  it("hides the platform group from a member", () => {
    expect(ids(visibleNav(grantsFor(["member"]), false, true, pageOf))).not.toContain("platform");
  });

  it("shows only the platform group and unrestricted items to a platform admin with no roles", () => {
    const groups = visibleNav(grantsFor([]), true, true, pageOf);
    expect(ids(groups)).toEqual(["work", "setup", "platform"]);
    const work = groups.find((g) => g.id === "work");
    const setup = groups.find((g) => g.id === "setup");
    expect(work?.items.map((i) => i.id)).toEqual(["overview"]);
    expect(setup?.items.map((i) => i.id)).toEqual(["apps", "settings"]);
    expect(setup?.items.find((i) => i.id === "settings")?.children?.map((c) => c.id)).toEqual([
      "general",
      "members",
      "teams",
      "ai",
    ]);
    expect(groups.find((g) => g.id === "platform")?.items.map((i) => i.id)).toEqual(["admin"]);
  });

  it("shows the Roles tab to roles that can read roles", () => {
    const tabs = (roles: Parameters<typeof grantsFor>[0]) =>
      sectionTabs(grantsFor(roles), "/settings/roles", {}, pageOf)?.tabs.map((t) => t.label) ?? [];
    expect(tabs(["owner"])).toEqual(["General", "Members", "Teams", "Roles", "WhatsApp accounts", "AI apps"]);
    expect(tabs(["member"])).toContain("Roles");
    expect(tabs(["billing"])).not.toContain("Roles");
  });
});

describe("activeNav", () => {
  it.each([
    ["/templates/abc", {}, { item: "templates", child: "email-templates" }],
    ["/templates/whatsapp/new", {}, { item: "templates", child: "whatsapp-templates" }],
    ["/campaigns/whatsapp/w1", {}, { item: "campaigns", child: "campaigns" }],
    ["/settings/whatsapp/connect", {}, { item: "settings", child: "whatsapp-accounts" }],
    ["/numbers/n1", {}, { item: "numbers" }],
    ["/whatsapp", {}, { item: "whatsapp" }],
    ["/campaigns/c1", {}, { item: "campaigns", child: "campaigns" }],
    ["/mail", {}, { item: "messages", child: "inbox" }],
    ["/mail", { tab: "unread" }, { item: "messages", child: "inbox" }],
    ["/mail", { tab: "sent" }, { item: "messages", child: "sent" }],
    ["/messages", {}, { item: "messages" }],
    ["/messages/m1", {}, { item: "messages" }],
    ["/", {}, { item: "overview" }],
    ["/settings/teams", {}, { item: "settings", child: "teams" }],
    ["/apps/a1/webhooks", {}, { item: "apps" }],
  ])("resolves %s", (pathname, search, expected) => {
    expect(activeNav(pathname, search)).toEqual(expected);
  });

  it("returns null for a path outside the nav", () => {
    expect(activeNav("/nowhere", {})).toBeNull();
  });
});

describe("createItems", () => {
  it("is empty when the workspace is suspended", () => {
    expect(createItems(grantsFor(["owner"]), true)).toEqual([]);
  });

  it("returns only the create actions a member may use", () => {
    const items = createItems(grantsFor(["member"]), false);
    const expected = createItems(grantsFor(["owner"]), false).filter((i) => allows(grantsFor(["member"]), i.need));
    expect(items.map((i) => i.id)).toEqual(expected.map((i) => i.id));
    expect(items.every((i) => allows(grantsFor(["member"]), i.need))).toBe(true);
    expect(items.map((i) => i.id)).not.toContain("app");
  });
});

describe("sectionTabs", () => {
  it("puts contacts and segments under Audience", () => {
    for (const path of ["/audience", "/audience/con_1", "/segments/ctl_1"])
      expect(sectionTabs(grantsFor(["owner"]), path, {}, pageOf)).toMatchObject({ id: "audience", title: "Audience", active: path.startsWith("/segments") ? "segments" : "contacts" });
  });

  it("lists the Mail tabs", () => {
    expect(sectionTabs(grantsFor(["owner"]), "/messages", {}, pageOf)).toMatchObject({ id: "messages", title: "Mail", active: "sent" });
    const tabs = sectionTabs(grantsFor(["owner"]), "/messages", {}, pageOf)?.tabs ?? [];
    expect(tabs.map((t) => t.id)).toEqual(["inbox", "sent", "failures", "bounces", "suppressions", "campaigns"]);
    expect(tabs.map((t) => t.label)).toEqual(["Inbox", "Sent", "Failed", "Bounces", "Suppressed", "Campaigns"]);
    expect(tabs.filter((t) => t.divider).map((t) => t.id)).toEqual(["failures", "campaigns"]);
  });

  it("keeps the Campaigns tabs on a campaigns page, though Mail also links there", () => {
    expect(sectionTabs(grantsFor(["owner"]), "/campaigns", {}, pageOf)).toMatchObject({ id: "campaigns" });
  });

  it("keeps the Mail tabs on a message page, and has none on a page without sections", () => {
    expect(sectionTabs(grantsFor(["owner"]), "/messages/abc", {}, pageOf)).toMatchObject({ title: "Mail", active: "sent" });
    expect(sectionTabs(grantsFor(["owner"]), "/domains", {}, pageOf)).toBeNull();
  });

  it("has one entry for mail and messages, not two", () => {
    const top = visibleNav(grantsFor(["owner"]), false, true, pageOf).flatMap((g) => g.items.map((i) => i.id));
    expect(top).toContain("messages");
    expect(top).not.toContain("mail");
  });

  it("lists Inbox with the other message tabs, and follows the tab search", () => {
    expect(sectionTabs(grantsFor(["owner"]), "/mail", {}, pageOf)).toMatchObject({ title: "Mail", active: "inbox" });
    expect(sectionTabs(grantsFor(["owner"]), "/mail", { tab: "sent" }, pageOf)).toMatchObject({ active: "sent" });
    const billing = sectionTabs(grantsFor(["billing"]), "/messages", {}, pageOf)?.tabs.map((t) => t.id) ?? [];
    expect(billing).not.toContain("inbox");
    expect(billing).not.toContain("sent");
  });

  it("gives an app its pages, then its settings one by one", () => {
    const webhooks = sectionTabs(grantsFor(["owner"]), "/apps/a1/webhooks", {}, pageOf);
    expect(webhooks).toMatchObject({ title: null, active: "webhooks" });
    expect(webhooks?.tabs.map((t) => t.label)).toEqual([
      "Overview", "Webhooks", "Settings", "Senders", "Customer source", "Unsubscribe page", "Advanced",
    ]);
    expect(sectionTabs(grantsFor(["owner"]), "/apps/a1/settings", {}, pageOf)).toMatchObject({ active: "general", back: "/apps" });
    expect(sectionTabs(grantsFor(["owner"]), "/apps/a1/settings", { tab: "senders" }, pageOf)).toMatchObject({ active: "senders" });
    expect(sectionTabs(grantsFor(["owner"]), "/apps/a1", {}, pageOf)).toMatchObject({ active: "overview" });
  });

  it("gives a domain its Records, Addresses and Bounces, and Settings only to the platform admin", () => {
    const labels = (admin: boolean) => sectionTabs(grantsFor(["owner"]), "/domains/dom_1", {}, pageOf, admin)?.tabs.map((t) => t.label);
    expect(labels(false)).toEqual(["Records", "Addresses", "Bounces"]);
    expect(labels(true)).toEqual(["Records", "Addresses", "Bounces", "Settings"]);
    expect(sectionTabs(grantsFor(["owner"]), "/domains/dom_1", { tab: "addresses" }, pageOf)).toMatchObject({ back: "/domains", active: "addresses" });
    expect(sectionTabs(grantsFor(["owner"]), "/domains/new", {}, pageOf)).toBeNull();
    expect(sectionTabs(grantsFor(["owner"]), "/domains/dom_1/bounce", {}, pageOf)).toMatchObject({ back: "/domains", active: "bounces" });
    const adding = sectionTabs(grantsFor(["owner"]), "/domains/addresses/new", { domainId: "dom_1" }, pageOf);
    expect(adding).toMatchObject({ back: "/domains", active: "addresses" });
    expect(adding?.tabs[0].params).toEqual({ domainId: "dom_1" });
    expect(sectionTabs(grantsFor(["owner"]), "/domains/addresses/new", {}, pageOf)).toBeNull();
    const opened = sectionTabs(grantsFor(["owner"]), "/domains/addresses/adr_1", {}, pageOf, false, "dom_1");
    expect(opened).toMatchObject({ back: "/domains", active: "addresses" });
    expect(opened?.tabs[0].params).toEqual({ domainId: "dom_1" });
    // The domain still loaded from the page before never takes over another page.
    expect(sectionTabs(grantsFor(["owner"]), "/domains", {}, pageOf, false, "dom_1")).toBeNull();
  });
});
