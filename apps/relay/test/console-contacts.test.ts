import { env, runInDurableObject, SELF } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { requireActor } from "../src/console/actor";
import { securityDb } from "../src/db/security/client";
import { securityAudit } from "../src/db/security/schema";
import { clientFor } from "../src/do/client";
import { addApp } from "../src/services/apps";
import { createContact, getContact, listContacts, updateContactDetails } from "../src/services/contacts";
import { addMember as addListMember, createSegment } from "../src/services/segments";
import { contactInput } from "../src/services/schemas";
import { addMember, cookieFor, createWorkspace, headersFor, ORIGIN, setActive, signIn } from "./console-helpers";
import { applyMigrations } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
  await SELF.fetch(`${ORIGIN}/sign-in`);
}, 120_000);

const input = (over: Record<string, unknown> = {}) =>
  contactInput.parse({ email: null, phone: null, firstName: null, lastName: null, section: null, tags: [], ...over });

// A refused store call has to be awaited inside an async helper, or the test run reports it as unhandled.
const refused = async (run: () => Promise<unknown>) =>
  run().then(
    () => "allowed",
    (err: Error) => err.message,
  );

async function setup(slug: string) {
  const cookie = await cookieFor(`${slug}@example.com`, "user");
  const workspaceId = await createWorkspace(cookie, `${slug} Co`);
  await setActive(cookie, workspaceId);
  const owner = await requireActor(env, headersFor(cookie));
  const { id: appId } = await addApp(env, owner, { name: "Web", slug: "web" });
  const list = await createSegment(env, owner, appId, { name: "News", consentSource: "express_optin" });
  return { cookie, workspaceId, owner, appId, list };
}

const page = (path: string, cookie: string) => SELF.fetch(`${ORIGIN}${path}`, { headers: { cookie } });

describe("contacts", () => {
  it("searches by name, email and phone, and filters by list, status, section and tag", async () => {
    const { owner, workspaceId, list } = await setup("con-search");
    await addListMember(env, owner, list.id, { email: "ana@x.test", firstName: "Ana", lastName: "Lim" });
    await addListMember(env, owner, list.id, { email: "bo@x.test" });
    await addListMember(env, owner, list.id, { email: "cy@x.test" });
    await createContact(env, owner, input({ phone: "+65 8123-4567", firstName: "Dee", section: "VIP", tags: ["Lunch"] }));
    await createContact(env, owner, input({ email: "100_off@x.test" }));
    await createContact(env, owner, input({ email: "100xoff@x.test" }));
    await runInDurableObject(clientFor(env, workspaceId), (_i, state) => {
      state.storage.sql.exec("INSERT INTO marketing_optout (email, domain, created_at) VALUES ('bo@x.test', 'shop.test', 1)");
      state.storage.sql.exec("INSERT INTO suppression (email, reason, created_at) VALUES ('cy@x.test', 'manual', 1)");
    });
    const find = async (q: Parameters<typeof listContacts>[2]) =>
      (await listContacts(env, owner, q)).rows.map((r) => r.email ?? r.phone).sort();
    expect(await find({})).toHaveLength(6);
    expect(await find({ q: "ana lim" })).toEqual(["ana@x.test"]);
    expect(await find({ q: "8123" })).toEqual(["+6581234567"]);
    expect(await find({ q: "+65 8123-45" })).toEqual(["+6581234567"]);
    expect(await find({ q: "0_o" })).toEqual(["100_off@x.test"]);
    expect(await find({ segmentId: list.id })).toEqual(["ana@x.test", "bo@x.test", "cy@x.test"]);
    expect(await find({ status: "subscribed" })).toEqual(["ana@x.test"]);
    expect(await find({ status: "unsubscribed" })).toEqual(["bo@x.test"]);
    expect(await find({ status: "suppressed" })).toEqual(["cy@x.test"]);
    expect(await find({ section: "VIP", tag: "lunch" })).toEqual(["+6581234567"]);
    const all = await listContacts(env, owner, {});
    expect(all.labels).toEqual({ sections: ["VIP"], tags: ["lunch"] });
    expect(all.rows.find((r) => r.phone)!.status).toBeNull();
    expect(all.rows.find((r) => r.email === "100_off@x.test")!.status).toBeNull();
  });

  it("pages through everyone once", async () => {
    const { owner, workspaceId } = await setup("con-pages");
    await runInDurableObject(clientFor(env, workspaceId), (_i, state) => {
      for (let i = 0; i < 120; i++)
        state.storage.sql.exec(
          "INSERT INTO contact (id, email, created_at, updated_at) VALUES (?, ?, ?, 1)",
          `con_${String(i).padStart(12, "0")}`, `p${i}@x.test`, Math.floor(i / 7),
        );
    });
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const next = await listContacts(env, owner, { cursor });
      seen.push(...next.rows.map((r) => r.id));
      cursor = next.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toHaveLength(120);
    expect(new Set(seen).size).toBe(120);
    expect(await refused(() => listContacts(env, owner, { cursor: "nonsense" }))).toBe("invalid cursor");
  });

  it("refuses a second contact with the same email or phone, and one with neither", async () => {
    const { owner } = await setup("con-dup");
    const { id } = await createContact(env, owner, input({ email: "Ana@x.test", phone: "+6581234567" }));
    const { id: other } = await createContact(env, owner, input({ email: "bo@x.test" }));
    expect(await refused(() => createContact(env, owner, input({ email: "ana@x.test" })))).toBe("contact exists");
    expect(await refused(() => createContact(env, owner, input({ phone: "+6581234567" })))).toBe("contact exists");
    expect(await refused(() => updateContactDetails(env, owner, other, input({ email: "bo@x.test", phone: "+6581234567" })))).toBe("contact exists");
    expect(await refused(() => createContact(env, owner, input()))).toBe("contact unreachable");
    expect((await getContact(env, owner, id)).email).toBe("ana@x.test");
  });

  it("edits details but never swaps a saved address, and keeps an unsubscribe", async () => {
    const { owner, workspaceId, list } = await setup("con-edit");
    await addListMember(env, owner, list.id, { email: "ana@x.test" });
    await runInDurableObject(clientFor(env, workspaceId), (_i, state) => {
      state.storage.sql.exec("INSERT INTO marketing_optout (email, domain, created_at) VALUES ('ana@x.test', 'shop.test', 1)");
    });
    const { id } = (await listContacts(env, owner, {})).rows[0];
    await updateContactDetails(env, owner, id, input({ email: "ana@x.test", phone: "+6581234567", firstName: "Ana", tags: ["B", "b"] }));
    const saved = await getContact(env, owner, id);
    expect(saved).toMatchObject({ phone: "+6581234567", firstName: "Ana", tags: ["b"], status: "unsubscribed", optedOut: ["shop.test"] });
    expect(saved.memberships).toMatchObject([{ segmentId: list.id, name: "News", consentSource: "express_optin" }]);
    expect(await refused(() => updateContactDetails(env, owner, id, input({ email: "new@x.test" })))).toBe("contact email fixed");
    expect(await refused(() => updateContactDetails(env, owner, id, input({ phone: "+6581234567" })))).toBe("contact email fixed");
    const audits = await securityDb(env).select().from(securityAudit).where(eq(securityAudit.target, id));
    expect(audits.map((a) => a.action)).toContain("contact.update");
    expect(JSON.stringify(audits)).not.toMatch(/ana@x\.test|81234567/);
  });

  it("keeps contacts away from app keys and other workspaces", async () => {
    const a = await setup("con-iso-a");
    const b = await setup("con-iso-b");
    const { id } = await createContact(env, a.owner, input({ email: "ana@x.test" }));
    const appKey = { ...a.owner, appId: a.appId };
    expect(await refused(() => listContacts(env, appKey, {}))).toBe("not found");
    expect(await refused(() => getContact(env, appKey, id))).toBe("not found");
    expect(await refused(() => updateContactDetails(env, appKey, id, input({ email: "ana@x.test" })))).toBe("not found");
    expect(await refused(() => getContact(env, b.owner, id))).toBe("not found");
    expect((await listContacts(env, b.owner, {})).rows).toEqual([]);
  });

  it("renders the pages, and shows billing neither the menu entry nor the people", async () => {
    const { cookie, owner, workspaceId } = await setup("con-ssr");
    const { id } = await createContact(env, owner, input({ email: "ana@x.test", firstName: "Ana", lastName: "Lim" }));
    const listed = await (await page("/audience", cookie)).text();
    expect(listed).toContain("Ana Lim");
    expect(listed).toContain("Add contact");
    expect(await (await page(`/audience/${id}`, cookie)).text()).toContain("Not in a segment");
    expect(await (await page("/audience/con_missing00000", cookie)).text()).toContain("Contact not found");

    await addMember(workspaceId, "billing-con@example.com", "billing");
    const billing = await signIn("billing-con@example.com");
    await setActive(billing, workspaceId);
    const hidden = await (await page("/audience", billing)).text();
    expect(hidden).not.toContain("ana@x.test");
    expect(hidden).not.toContain("Ana Lim");
    expect(await (await page("/", billing)).text()).not.toContain('href="/audience"');
  });
});
