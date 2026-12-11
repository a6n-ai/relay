import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AppLifecycleCard } from "../src/components/apps/app-lifecycle-card";

const dialog = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));
vi.mock("../src/components/page/confirm-dialog", () => ({
  ConfirmDialog: (props: Record<string, unknown>) => {
    dialog.props = props;
    return null;
  },
}));
vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ invalidate: async () => {} }), useNavigate: () => async () => {} }));

const clean = { canDelete: true, history: { messages: 0, campaigns: 0, members: 0 }, addresses: [], mailboxes: 0, archivedAt: null };
const render = (standing: Record<string, unknown> = {}, props: Record<string, unknown> = {}) => {
  dialog.props = null;
  return renderToStaticMarkup(createElement(AppLifecycleCard, { appId: "a1", appName: "Shop", standing: { ...clean, ...standing } as never, canWrite: true, ...props }));
};

describe("AppLifecycleCard", () => {
  it("offers delete when nothing blocks it", () => {
    const html = render();
    expect(html).toContain("Delete app");
    expect(html).not.toContain("Archive app");
    expect(dialog.props).toMatchObject({
      title: "Delete Shop?",
      description: "Its API keys and drafts are removed. This cannot be undone.",
      confirmLabel: "Delete app",
      typed: "Shop",
    });
  });

  it("offers archive and says history is why delete is not offered", () => {
    const html = render({ canDelete: false, history: { messages: 3, campaigns: 0, members: 2 } });
    expect(html).toContain("Archive app");
    expect(html).not.toContain("Delete app");
    expect(html).toContain("mail and contacts");
    expect(dialog.props).toMatchObject({
      title: "Archive Shop?",
      description: "It stops sending and receiving and its API keys stop working. Its history stays. Team members' mailboxes keep working. You can restore it later.",
      confirmLabel: "Archive app",
    });
  });

  it("lists the addresses to move or remove first", () => {
    const html = render({ canDelete: false, addresses: [{ id: "x", email: "hi@acme.com" }, { id: "y", email: "ops@acme.com" }] });
    expect(html).toContain("Archive app");
    expect(html).toContain("hi@acme.com, ops@acme.com");
    expect(html).toContain("Move address");
  });

  it("explains team mailboxes", () => {
    const html = render({ canDelete: false, mailboxes: 2 });
    expect(html).toContain("Team members&#x27; mailboxes live in this app, so it can&#x27;t be deleted.");
    expect(html).toContain("Archive app");
  });

  it("offers restore for an archived app and says a new key is needed", () => {
    const html = render({ canDelete: false, archivedAt: new Date() });
    expect(html).toContain("Restore app");
    expect(html).not.toContain("Archive app");
    expect(html).not.toContain("Delete app");
    expect(html).toContain("archived");
    expect(dialog.props).toMatchObject({ confirmLabel: "Restore app", destructive: false });
    expect(String(dialog.props?.description)).toContain("new API key");
  });

  it("shows nothing without write access", () => {
    expect(render({}, { canWrite: false })).toBe("");
    expect(dialog.props).toBeNull();
  });
});
