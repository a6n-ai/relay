import { afterEach, describe, expect, it, vi } from "vitest";
import { FilterMenu } from "../src/components/page/filter-menu";
import { fillPath } from "../src/components/lib/path";
import { viewPref } from "../src/components/page/view-pref";
import { eventLabel } from "../src/components/messages/event-label";

describe("list kit", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("drops the cursor on a new filter", () => {
    expect(FilterMenu({ facets: [], value: {}, onChange: () => {} }).props.reset).toEqual(["cursor"]);
  });

  it("falls back to list for unknown stored values", () => {
    const store: Record<string, string> = { "relay-view:/apps": "bogus", "relay-view:/segments": "grid" };
    vi.stubGlobal("localStorage", { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => void (store[k] = v) });
    expect(viewPref.read("/apps")).toBe("list");
    expect(viewPref.read("/segments")).toBe("grid");
    expect(viewPref.read("/none")).toBe("list");
    expect(viewPref.read("/none", "grid")).toBe("grid");
    expect(viewPref.read("/apps", "grid")).toBe("grid");
    viewPref.write("/none", "grid");
    expect(viewPref.read("/none")).toBe("grid");
  });
});

describe("kit row links", () => {
  it("puts route params into the path", () => {
    expect(fillPath("/apps/$appId/webhooks/$webhookId", { appId: "a1", webhookId: "w1" })).toBe("/apps/a1/webhooks/w1");
    expect(fillPath("/apps")).toBe("/apps");
  });
});

describe("event names", () => {
  it("shows plain words for provider event types and keeps the rest", () => {
    const names = {
      Send: "Sent",
      Delivery: "Delivered",
      Open: "Opened",
      Click: "Clicked",
      Bounce: "Bounced",
      Complaint: "Marked as spam",
      DeliveryDelay: "Delayed",
      Reject: "Rejected",
      RenderingFailure: "Could not be built",
      Queued: "Queued",
      toString: "toString",
    };
    for (const [type, label] of Object.entries(names)) expect(eventLabel(type)).toBe(label);
  });
});
