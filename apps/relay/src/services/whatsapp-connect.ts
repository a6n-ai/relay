import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { uniqueViolation } from "../auth/session";
import { hmacSha256, toHex } from "../core/crypto";
import { describeError } from "../core/log";
import { decryptSecret, encryptSecret } from "../core/webhook-crypto";
import {
  exchangeCode, inspectToken, type MetaApp, NEEDED_SCOPES, readAccount, registerNumber, subscribeApp, unsubscribeApp,
} from "../core/whatsapp/connect";
import { coreDb } from "../db/core/client";
import { whatsappAccount, whatsappMetaApp, whatsappNumber } from "../db/core/schema";
import { securityDb } from "../db/security/client";
import { app } from "../db/security/schema";
import type { Env } from "../env";
import { META_REFUSED_CONNECT_LEAD, RelayError } from "../shared/errors";
import { newId } from "../shared/ids";
import { id } from "./schemas";
import { audit, type Principal } from "./principal";
import { openAccountToken, requireManage, tokenAad, tokenKey } from "./whatsapp-numbers";

const metaId = z.string().trim().regex(/^\d{5,30}$/);
const secret = z.string().trim().min(20).max(2000);

export const connectOwnSchema = z.strictObject({
  appId: id,
  metaAppId: metaId,
  appSecret: z.string().trim().regex(/^[0-9a-f]{32}$/i),
  wabaId: metaId,
  accessToken: secret,
});
export const connectSignupSchema = z.strictObject({
  appId: id,
  code: z.string().min(1).max(4000),
  // What Meta's window said. Both are checked against the token.
  wabaId: metaId.optional(),
  phoneNumberId: metaId.optional(),
});
export const newTokenSchema = z.strictObject({ accountId: id, accessToken: secret });

const secretAad = (workspaceId: string, metaAppId: string) => `whatsapp-app:${workspaceId}:${metaAppId}`;
const refused = (reason: string | null) =>
  new RelayError("whatsapp_connect_refused", undefined, reason ? `${META_REFUSED_CONNECT_LEAD} ${reason}` : undefined);

/** What Meta's sign-up window needs, or null while Relay's own Meta app is not set up for clients. */
export const signupConfig = (env: Env): { metaAppId: string; configId: string } | null =>
  env.WHATSAPP_APP_ID && env.WHATSAPP_APP_SECRET && env.WHATSAPP_SIGNUP_CONFIG_ID
    ? { metaAppId: env.WHATSAPP_APP_ID, configId: env.WHATSAPP_SIGNUP_CONFIG_ID }
    : null;

// The same number always gets the same PIN, so registering it again works and nothing has to be stored.
async function pinFor(env: Env, phoneNumberId: string): Promise<string> {
  const mac = await hmacSha256(tokenKey(env), `whatsapp-pin:${phoneNumberId}`);
  return String(new DataView(mac.buffer, mac.byteOffset).getUint32(0) % 1_000_000).padStart(6, "0");
}

async function checkToken(metaApp: MetaApp, token: string, fetchImpl: typeof fetch) {
  const info = await inspectToken(metaApp, token, fetchImpl);
  if (!info) throw new RelayError("whatsapp_app_details");
  if (!info.valid) throw new RelayError("whatsapp_token_invalid");
  if (NEEDED_SCOPES.some((s) => !info.scopes.includes(s))) throw new RelayError("whatsapp_token_scopes");
  return info;
}

type Link = {
  appId: string;
  wabaId: string;
  token: string;
  expiresAt: Date | null;
  // The client's own Meta app; absent for Relay's.
  own?: MetaApp;
  register?: string;
};

// `notAdded` holds the numbers Meta would not register, with its reason. They are not saved, because they cannot send.
export type Connected = { id: string; notAdded: { phone: string; reason: string | null }[] };

async function link(env: Env, p: Principal, input: Link, fetchImpl: typeof fetch): Promise<Connected> {
  const { wabaId, token, own } = input;
  const [ownedApp] = await securityDb(env).select({ id: app.id }).from(app).where(and(eq(app.id, input.appId), eq(app.workspaceId, p.workspaceId)));
  if (!ownedApp) throw new RelayError("not found");

  const db = coreDb(env);
  const [[existing], [metaApp]] = await Promise.all([
    db.select({ id: whatsappAccount.id, workspaceId: whatsappAccount.workspaceId }).from(whatsappAccount).where(eq(whatsappAccount.wabaId, wabaId)),
    own ? db.select().from(whatsappMetaApp).where(eq(whatsappMetaApp.metaAppId, own.appId)) : [],
  ]);
  if (existing && existing.workspaceId !== p.workspaceId) throw new RelayError("whatsapp account in use");
  if (metaApp && metaApp.workspaceId !== p.workspaceId) throw new RelayError("whatsapp account in use");

  const found = await readAccount(token, wabaId, fetchImpl);
  if (!found.ok) throw refused(found.reason);
  if (found.numbers.length === 0) throw new RelayError("whatsapp_no_numbers");
  if (input.register && !found.numbers.some((n) => n.phoneNumberId === input.register)) throw new RelayError("whatsapp_no_numbers");
  const known = await db
    .select({ id: whatsappNumber.id, phoneNumberId: whatsappNumber.phoneNumberId, accountId: whatsappNumber.accountId })
    .from(whatsappNumber)
    .where(inArray(whatsappNumber.phoneNumberId, found.numbers.map((n) => n.phoneNumberId)));
  if (known.some((n) => n.accountId !== existing?.id)) throw new RelayError("whatsapp number in use");

  const subscribed = await subscribeApp(token, wabaId, fetchImpl);
  if (!subscribed.ok) throw refused(subscribed.reason);
  const numbers: typeof found.numbers = [];
  const notAdded: Connected["notAdded"] = [];
  for (const number of found.numbers) {
    const chosen = number.phoneNumberId === input.register;
    // A number that already works is left alone: registering it again could change its PIN.
    if (chosen || number.pending) {
      const registered = await registerNumber(token, number.phoneNumberId, await pinFor(env, number.phoneNumberId), fetchImpl);
      if (!registered.ok) {
        if (chosen) throw refused(registered.reason);
        notAdded.push({ phone: number.phone, reason: registered.reason });
        continue;
      }
    }
    numbers.push(number);
  }
  if (numbers.length === 0) throw refused(notAdded[0]!.reason);

  const accountId = existing?.id ?? newId("waa");
  const metaAppRef = own ? (metaApp?.id ?? newId("wma")) : null;
  const account = {
    metaAppRef,
    name: found.name,
    tokenEnc: await encryptSecret(tokenKey(env), token, tokenAad({ workspaceId: p.workspaceId, wabaId })),
    tokenExpiresAt: input.expiresAt,
    status: "connected" as const,
  };
  const ids = new Map(known.map((n) => [n.phoneNumberId, n.id]));
  const saveNumbers = numbers.map(({ phoneNumberId, phone }) => {
    const numberId = ids.get(phoneNumberId);
    return numberId
      ? db.update(whatsappNumber).set({ phone, updatedAt: new Date() }).where(eq(whatsappNumber.id, numberId))
      : db.insert(whatsappNumber).values({ accountId, workspaceId: p.workspaceId, appId: input.appId, phoneNumberId, phone });
  });
  const saveAccount = existing
    ? db.update(whatsappAccount).set({ ...account, updatedAt: new Date() }).where(eq(whatsappAccount.id, accountId))
    : db.insert(whatsappAccount).values({ id: accountId, workspaceId: p.workspaceId, wabaId, ...account });
  const saveApp = [];
  if (own && metaAppRef) {
    const secretEnc = await encryptSecret(tokenKey(env), own.secret, secretAad(p.workspaceId, own.appId));
    saveApp.push(
      metaApp
        ? db.update(whatsappMetaApp).set({ secretEnc, updatedAt: new Date() }).where(eq(whatsappMetaApp.id, metaAppRef))
        : db.insert(whatsappMetaApp).values({
            id: metaAppRef,
            workspaceId: p.workspaceId,
            metaAppId: own.appId,
            secretEnc,
            verifyToken: toHex(crypto.getRandomValues(new Uint8Array(24))),
          }),
    );
  }
  try {
    const [first, ...rest] = [...saveApp, saveAccount, ...saveNumbers];
    await db.batch([first!, ...rest]);
  } catch (err) {
    // Someone connected the same account, app or number a moment earlier.
    if (["whatsapp_account.waba_id", "whatsapp_meta_app.meta_app_id", "whatsapp_number.phone_number_id"].some((c) => uniqueViolation(err, c))) {
      throw new RelayError("whatsapp account in use");
    }
    throw err;
  }
  await audit(env, p, "whatsapp_account.connect", accountId, { wabaId, via: own ? "own" : "relay" });
  try {
    await env.WHATSAPP_EVENTS.send({ kind: "templates", wabaId });
  } catch (err) {
    // The daily job reads them later.
    console.error("whatsapp: template sync not queued", describeError(err));
  }
  return { id: accountId, notAdded };
}

export async function connectOwnApp(env: Env, p: Principal, input: z.infer<typeof connectOwnSchema>, fetchImpl: typeof fetch = fetch) {
  requireManage(p);
  const own = { appId: input.metaAppId, secret: input.appSecret };
  const { expiresAt } = await checkToken(own, input.accessToken, fetchImpl);
  return link(env, p, { appId: input.appId, wabaId: input.wabaId, token: input.accessToken, expiresAt, own }, fetchImpl);
}

export async function connectSignup(env: Env, p: Principal, input: z.infer<typeof connectSignupSchema>, fetchImpl: typeof fetch = fetch) {
  requireManage(p);
  if (!signupConfig(env)) throw new RelayError("whatsapp_signup_unavailable");
  const relay = { appId: env.WHATSAPP_APP_ID!, secret: env.WHATSAPP_APP_SECRET! };
  const token = await exchangeCode(relay, input.code, fetchImpl);
  if (!token) throw new RelayError("whatsapp_signup_failed");
  const { expiresAt, accounts } = await checkToken(relay, token, fetchImpl);
  // The window can close before it names the account; the token names it too.
  const wabaId = input.wabaId ?? (accounts.length === 1 ? accounts[0] : undefined);
  if (!wabaId) throw new RelayError("whatsapp_signup_failed");
  return link(env, p, { appId: input.appId, wabaId, token, expiresAt, register: input.phoneNumberId }, fetchImpl);
}

async function ownedAccount(env: Env, p: Principal, accountId: string) {
  const [row] = await coreDb(env)
    .select({ account: whatsappAccount, metaApp: whatsappMetaApp })
    .from(whatsappAccount)
    .leftJoin(whatsappMetaApp, eq(whatsappMetaApp.id, whatsappAccount.metaAppRef))
    .where(and(eq(whatsappAccount.id, accountId), eq(whatsappAccount.workspaceId, p.workspaceId)));
  if (!row) throw new RelayError("not found");
  return row;
}

/** Replaces an own app's token, and picks up numbers added at Meta since. */
export async function replaceToken(env: Env, p: Principal, input: z.infer<typeof newTokenSchema>, fetchImpl: typeof fetch = fetch) {
  requireManage(p);
  const { account, metaApp } = await ownedAccount(env, p, input.accountId);
  if (!metaApp) throw new RelayError("invalid input");
  const [number] = await coreDb(env)
    .select({ appId: whatsappNumber.appId })
    .from(whatsappNumber)
    .where(eq(whatsappNumber.accountId, account.id))
    .orderBy(whatsappNumber.createdAt)
    .limit(1);
  if (!number) throw new RelayError("whatsapp_no_numbers");
  const own = { appId: metaApp.metaAppId, secret: await openAppSecret(env, metaApp) };
  const { expiresAt } = await checkToken(own, input.accessToken, fetchImpl);
  return link(env, p, { appId: number.appId, wabaId: account.wabaId, token: input.accessToken, expiresAt, own }, fetchImpl);
}

/** Sending stops at once; conversations stay, and the same workspace can connect again. */
export async function disconnectAccount(env: Env, p: Principal, accountId: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  requireManage(p);
  const { account, metaApp } = await ownedAccount(env, p, accountId);
  if (account.status === "disconnected") return;
  // Only Relay's own app is taken off: a client's app may serve their other tools. Meta's answer changes nothing here.
  if (!metaApp) await unsubscribeApp(await openAccountToken(env, account), account.wabaId, fetchImpl);
  await coreDb(env)
    .update(whatsappAccount)
    .set({ status: "disconnected", tokenEnc: "", tokenExpiresAt: null, updatedAt: new Date() })
    .where(eq(whatsappAccount.id, account.id));
  await audit(env, p, "whatsapp_account.disconnect", account.id, { wabaId: account.wabaId });
}

export async function listWhatsAppAccounts(env: Env, p: Principal) {
  requireManage(p);
  const rows = await coreDb(env)
    .select({
      id: whatsappAccount.id,
      name: whatsappAccount.name,
      wabaId: whatsappAccount.wabaId,
      status: whatsappAccount.status,
      metaAppRef: whatsappAccount.metaAppRef,
    })
    .from(whatsappAccount)
    .where(eq(whatsappAccount.workspaceId, p.workspaceId))
    .orderBy(whatsappAccount.createdAt, whatsappAccount.id);
  return rows.map(({ metaAppRef, ...row }) => ({ ...row, ownApp: metaAppRef !== null }));
}

export async function getWhatsAppAccount(env: Env, p: Principal, accountId: string) {
  requireManage(p);
  const { account, metaApp } = await ownedAccount(env, p, accountId);
  const numbers = await coreDb(env)
    .select({ id: whatsappNumber.id, phone: whatsappNumber.phone })
    .from(whatsappNumber)
    .where(eq(whatsappNumber.accountId, account.id))
    .orderBy(whatsappNumber.createdAt, whatsappNumber.id);
  return {
    id: account.id,
    name: account.name,
    wabaId: account.wabaId,
    status: account.status,
    tokenExpiresAt: account.tokenExpiresAt,
    numbers,
    webhook: metaApp && {
      metaAppId: metaApp.metaAppId,
      url: `${env.BETTER_AUTH_URL}/api/webhooks/whatsapp/${metaApp.id}`,
      verifyToken: metaApp.verifyToken,
      verifiedAt: metaApp.verifiedAt,
    },
  };
}

type MetaAppRow = typeof whatsappMetaApp.$inferSelect;
const openAppSecret = (env: Env, row: MetaAppRow) => decryptSecret(tokenKey(env), row.secretEnc, secretAad(row.workspaceId, row.metaAppId));

/** A client's own Meta app, for its webhook address. */
export async function findMetaApp(env: Env, ref: string) {
  const db = coreDb(env);
  const [row] = await db.select().from(whatsappMetaApp).where(eq(whatsappMetaApp.id, ref));
  if (!row) return null;
  return {
    verifyToken: row.verifyToken,
    openSecret: () => openAppSecret(env, row),
    markVerified: () => db.update(whatsappMetaApp).set({ verifiedAt: new Date() }).where(eq(whatsappMetaApp.id, ref)),
    // The client knows this app's secret and could sign anything, so it may speak only for its own accounts.
    async owns() {
      const rows = await db
        .select({ wabaId: whatsappAccount.wabaId, phoneNumberId: whatsappNumber.phoneNumberId })
        .from(whatsappAccount)
        .leftJoin(whatsappNumber, eq(whatsappNumber.accountId, whatsappAccount.id))
        .where(eq(whatsappAccount.metaAppRef, ref));
      return { accounts: new Set(rows.map((r) => r.wabaId)), numbers: new Set(rows.map((r) => r.phoneNumberId)) };
    },
  };
}
