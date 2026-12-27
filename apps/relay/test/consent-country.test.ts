import { env, runInDurableObject } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { applyMigrations } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
});

const DAY = 86_400_000;

// Who may be mailed under each country's rule. The audience: an express list, an event list, a purchase list (one fresh, one 731 days old)
// and an operator-attested import.
async function previewFor(country: string | undefined) {
  const ws = `ws_consent_${country ?? "none"}`;
  const stub = env.CLIENT.get(env.CLIENT.idFromName(ws));
  const segments = {
    express: await stub.createSegment(ws, "app_1", { name: "E", consentSource: "express_optin" }),
    event: await stub.createSegment(ws, "app_1", { name: "V", consentSource: "event_signup" }),
    purchase: await stub.createSegment(ws, "app_1", { name: "P", consentSource: "purchase" }),
    imported: await stub.createSegment(ws, "app_1", { name: "I", consentSource: "import_other" }),
  };
  await stub.addMember(ws, segments.express.id, { email: "express@x.com" });
  await stub.addMember(ws, segments.event.id, { email: "event@x.com" });
  await stub.addMember(ws, segments.purchase.id, { email: "fresh@x.com", consentAt: Date.now() - 10 * DAY });
  await stub.addMember(ws, segments.purchase.id, { email: "old@x.com", consentAt: Date.now() - 731 * DAY });
  await stub.addMember(ws, segments.imported.id, { email: "import@x.com" });
  await runInDurableObject(stub, (_i, state) => {
    state.storage.kv.put("limits:v2", { monthlyQuota: 0, postalAddress: "1 Main St", status: "active", senders: {}, fetchedAt: Date.now(), ...(country ? { country } : {}) });
  });
  return stub.previewAudience(ws, "app_1", Object.values(segments).map((l) => l.id), null);
}

describe("consent follows the workspace country", () => {
  it("Canada: yes, event, a purchase under two years and an attested import; not the old purchase", async () => {
    expect(await previewFor("CA")).toEqual({ members: 5, suppressed: 0, lapsed: 1, sendable: 4 });
  });

  it("a workspace with no country on record keeps the Canadian rule", async () => {
    expect(await previewFor(undefined)).toEqual({ members: 5, suppressed: 0, lapsed: 1, sendable: 4 });
  });

  it("United States: everyone is mailable until they unsubscribe, purchases never expire", async () => {
    expect(await previewFor("US")).toEqual({ members: 5, suppressed: 0, lapsed: 0, sendable: 5 });
  });

  it.each(["IN", "AE"])("%s: only a recorded yes (express or event signup)", async (country) => {
    expect(await previewFor(country)).toEqual({ members: 5, suppressed: 0, lapsed: 3, sendable: 2 });
  });
});
