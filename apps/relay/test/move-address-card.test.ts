import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MoveAddressCard, moveErrorText } from "../src/components/domains/move-address-card";

const dialog = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));
vi.mock("../src/components/page/confirm-dialog", () => ({
  ConfirmDialog: (props: Record<string, unknown>) => {
    dialog.props = props;
    return null;
  },
}));
vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ invalidate: async () => {} }) }));

const apps = [
  { id: "a1", name: "Shop" },
  { id: "a2", name: "Blog" },
];
const address = { id: "ad1", email: "hi@acme.com", kind: "both", appId: "a1", appName: "Shop" };
const render = (props: Partial<Parameters<typeof MoveAddressCard>[0]> = {}) => {
  dialog.props = null;
  return renderToStaticMarkup(createElement(MoveAddressCard, { address, apps, canWrite: true, ...props }));
};

describe("MoveAddressCard", () => {
  it("offers the move and names the old and new app in the confirm text", () => {
    const html = render();
    expect(html).toContain("Move address");
    expect(dialog.props).toMatchObject({
      title: "Move hi@acme.com to Blog?",
      description: "New mail to it goes to Blog. Past mail stays in Shop. If it is the default sender for Shop, that default is cleared.",
      confirmLabel: "Move address",
    });
  });
  it("never offers an archived app", () => {
    const html = render({ apps: [...apps, { id: "a3", name: "Old", archivedAt: new Date() }] });
    expect(html).toContain("Blog");
    expect(html).not.toContain("Old");
    expect(render({ apps: [apps[0]!, { id: "a3", name: "Old", archivedAt: new Date() }] })).not.toContain("Move address");
  });
  it("keeps the app name when the person cannot list apps", () => {
    const html = render({ apps: [], address: { ...address, appName: "Main" } });
    expect(html).toContain("Main");
    expect(html).not.toContain("Unknown app");
  });
  it("is hidden without write access, for a personal mailbox and with no other app", () => {
    for (const html of [render({ canWrite: false }), render({ address: { ...address, kind: "personal" } }), render({ apps: [apps[0]!] })]) {
      expect(html).toContain("Shop");
      expect(html).not.toContain("Move address");
    }
    expect(dialog.props).toBeNull();
  });
});

describe("moveErrorText", () => {
  it("shows the in-use message as sent so the names reach the person", () => {
    const msg = 'Still the sender of campaigns "Spring". Change their sender, then move the address.';
    expect(moveErrorText(new Error(msg))).toBe(msg);
  });
  it("uses the fixed copy for other refusals and a fallback otherwise", () => {
    expect(moveErrorText(new Error("same app"))).toBe("The address is already in that app.");
    expect(moveErrorText(new Error("internal error"))).toBe("Could not move the address.");
  });
});
