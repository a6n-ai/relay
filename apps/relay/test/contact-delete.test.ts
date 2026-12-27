import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { requireActor } from "../src/console/actor";
import { r2Keys } from "../src/core/r2-keys";
import { coreDb } from "../src/db/core/client";
import { address } from "../src/db/core/schema";
import { clientFor } from "../src/do/client";
import { addApp } from "../src/services/apps";
import { deleteContact, getContact, listContacts } from "../src/services/contacts";
import { addMember as addListMember, createSegment } from "../src/services/segments";
import { addMember, cookieFor, createWorkspace, headersFor, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
  await SELF.fetch(`${ORIGIN}/sign-in`);
}, 120_000);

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
  await addListMember(env, owner, list.id, { email: "ana@x.test", phone: "+6591110001" });
  await addListMember(env, owner, list.id, { email: "bo@x.test", phone: "+6591110002" });
  const { rows } = await listContacts(env, owner, {});
  const idOf = (email: string) => rows.find((c) => c.email === email)!.id;
  const inDo = <T>(run: (sql: SqlStorage) => T): Promise<T> => runInDurableObject(clientFor(env, workspaceId), (_i, state) => run(state.storage.sql));
  return { workspaceId, owner, appId, ana: idOf("ana@x.test"), bo: idOf("bo@x.test"), inDo };
}

describe("deleting a contact", { timeout: 90_000 }, () => {
  it("removes their details, mail, chats and files, and nobody else's", async () => {
    const t = await setup("del-all");
    const personal = "adr_personal00001";
    await coreDb(env).insert(address).values({ id: personal, workspaceId: t.workspaceId, appId: t.appId, email: "me@del-all.test", kind: "personal", ownerUserId: t.owner.userId });
    const html = r2Keys.msgHtml(t.workspaceId, "msg_ana1");
    const own = r2Keys.whatsappMedia(t.workspaceId, "wam_ana");
    const shared = r2Keys.whatsappMedia(t.workspaceId, "shared");
    for (const key of [html, own, shared]) await env.MAIL.put(key, "x");
    await t.inDo((sql) => {
      sql.exec("INSERT INTO campaign (id, app_id, name, status, queued, sent, created_at, updated_at) VALUES ('cmp_1', ?, 'Sale', 'sending', 1, 1, 1, 1)", t.appId);
      const mail = (id: string, dir: "in" | "out", who: string, over: { status?: string; box?: string; html?: string; campaign?: string } = {}) =>
        sql.exec(
          `INSERT INTO message (id, app_id, direction, stream, status, from_email, to_email, subject, address_id, html_key, campaign_id, created_at, updated_at)
           VALUES (?, ?, ?, 'marketing', ?, ?, ?, 'Hi', ?, ?, ?, 1, 1)`,
          id, t.appId, dir, over.status ?? "sent", dir === "in" ? who : "shop@x.test", dir === "in" ? "shop@x.test" : who, over.box ?? null, over.html ?? null, over.campaign ?? null,
        );
      mail("msg_ana1", "in", "Ana@x.test", { html });
      mail("msg_ana2", "out", "ana@x.test", { campaign: "cmp_1" });
      mail("msg_ana3", "out", "ana@x.test", { campaign: "cmp_1", status: "queued" });
      for (let i = 0; i < 120; i++) mail(`msg_many${i}`, "out", "ana@x.test");
      mail("msg_private", "in", "ana@x.test", { box: personal });
      mail("msg_bo", "in", "bo@x.test");
      sql.exec("INSERT INTO marketing_optout (email, domain, created_at) VALUES ('ana@x.test', 'x.test', 1)");
      sql.exec("INSERT INTO wa_optout (identity_hash, source, created_at) VALUES ('hash', 'customer', 1)");
      for (const [who, contact, phone, key] of [["ana", t.ana, "+6591110001", own], ["bo", t.bo, "+6591110002", shared]] as const) {
        sql.exec("INSERT INTO wa_contact (id, account_id, phone, contact_id, linked_phone, created_at, updated_at) VALUES (?, 'waa_1', ?, ?, ?, 1, 1)", `wac_${who}`, phone, contact, phone);
        sql.exec("INSERT INTO wa_conversation (id, contact_id, number_id, status, last_message_at, created_at, updated_at) VALUES (?, ?, 'wan_1', 'open', 1, 1, 1)", `wav_${who}`, `wac_${who}`);
        for (const [n, k] of [["", key], ["_s", shared]]) {
          sql.exec(
            `INSERT INTO wa_message (id, conversation_id, number_id, app_id, direction, type, payload, status, occurred_at, created_at, updated_at)
             VALUES (?, ?, 'wan_1', ?, 'in', 'image', '{}', 'received', 1, 1, 1)`,
            `wam_${who}${n}`, `wav_${who}`, t.appId,
          );
          sql.exec("INSERT INTO wa_media (message_id, kind, content_type, status, r2_key, created_at, updated_at) VALUES (?, 'image', 'image/png', 'ready', ?, 1, 1)", `wam_${who}${n}`, k);
        }
        sql.exec("INSERT INTO wa_note (id, conversation_id, user_id, body, created_at) VALUES (?, ?, 'u', 'note', 1)", `won_${who}`, `wav_${who}`);
      }
    });

    await deleteContact(env, t.owner, t.ana);

    const left = await t.inDo((sql) => {
      const ids = (table: string, col = "id") => sql.exec<{ v: string }>(`SELECT ${col} AS v FROM ${table} ORDER BY 1`).toArray().map((r) => r.v);
      return {
        contact: ids("contact", "email"),
        member: ids("segment_member", "contact_id"),
        message: ids("message"),
        chats: [ids("wa_contact"), ids("wa_conversation"), ids("wa_message"), ids("wa_media", "message_id"), ids("wa_note")],
        stops: [ids("marketing_optout", "email"), ids("wa_optout", "identity_hash")],
        campaign: sql.exec("SELECT queued, sent FROM campaign").one(),
      };
    });
    expect(left).toEqual({
      contact: ["bo@x.test"],
      member: [t.bo],
      message: ["msg_bo", "msg_private"],
      chats: [["wac_bo"], ["wav_bo"], ["wam_bo", "wam_bo_s"], ["wam_bo", "wam_bo_s"], ["won_bo"]],
      stops: [["ana@x.test"], ["hash"]],
      campaign: { queued: 0, sent: 1 },
    });
    expect([await env.MAIL.head(html), await env.MAIL.head(own)]).toEqual([null, null]);
    expect(await env.MAIL.head(shared)).not.toBeNull();
    expect(await refused(() => getContact(env, t.owner, t.ana))).toBe("not found");
    expect(await refused(() => deleteContact(env, t.owner, t.ana))).toBe("not found");
  });

  it("is refused to a member who cannot manage mail and chats", async () => {
    const t = await setup("del-role");
    const member = await requireActor(env, headersFor(await addMember(t.workspaceId, "del-role-m@example.com", "member")));
    expect(await refused(() => deleteContact(env, member, t.ana))).toBe("forbidden");
    expect(await getContact(env, t.owner, t.ana)).toMatchObject({ email: "ana@x.test" });
  });
});
