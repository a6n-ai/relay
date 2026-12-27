import { GRAPH_URL, scrub } from "./graph";

const TIMEOUT_MS = 20_000;
export const NEEDED_SCOPES = ["whatsapp_business_management", "whatsapp_business_messaging"];

export type MetaApp = { appId: string; secret: string };
// reason is Meta's own explanation; null when Meta gave none.
type Answer = { ok: true; body: any } | { ok: false; reason: string | null };

async function ask(secrets: string[], path: string, init: RequestInit, fetchImpl: typeof fetch): Promise<Answer> {
  let res: Response;
  try {
    res = await fetchImpl(`${GRAPH_URL}/${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    return { ok: false, reason: null };
  }
  const body: any = await res.json().catch(() => null);
  if (res.ok && body) return { ok: true, body };
  const said = body?.error?.error_user_msg ?? body?.error?.message;
  return { ok: false, reason: typeof said === "string" && said ? secrets.reduce((text, s) => scrub(text, s), said) : null };
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/** What a token is for. Asking as the app itself also proves that its ID and secret belong together. */
export async function inspectToken(app: MetaApp, token: string, fetchImpl: typeof fetch) {
  const answer = await ask([app.secret, token], `debug_token?${new URLSearchParams({ input_token: token })}`, { headers: bearer(`${app.appId}|${app.secret}`) }, fetchImpl);
  if (!answer.ok) return null;
  const d = answer.body.data ?? {};
  const targets = (Array.isArray(d.granular_scopes) ? d.granular_scopes : []).find((s: any) => s?.scope === NEEDED_SCOPES[0])?.target_ids;
  return {
    valid: d.is_valid === true && String(d.app_id) === app.appId,
    scopes: Array.isArray(d.scopes) ? d.scopes.map(String) : [],
    // Meta gives 0 for a token without an end date.
    expiresAt: typeof d.expires_at === "number" && d.expires_at > 0 ? new Date(d.expires_at * 1000) : null,
    // The WhatsApp accounts the token was limited to, when Meta says.
    accounts: Array.isArray(targets) ? targets.map(String) : [],
  };
}

/** Meta's sign-up window returns a code that lives five minutes. Null when Meta does not take it. */
export async function exchangeCode(app: MetaApp, code: string, fetchImpl: typeof fetch): Promise<string | null> {
  const query = new URLSearchParams({ client_id: app.appId, client_secret: app.secret, code });
  const answer = await ask([app.secret, code], `oauth/access_token?${query}`, {}, fetchImpl);
  return answer.ok && typeof answer.body.access_token === "string" ? answer.body.access_token : null;
}

// `pending`: Meta has the number but it cannot send until it is registered.
export type FoundNumber = { phoneNumberId: string; phone: string; pending: boolean };

/** The account's name and numbers, read with its own token: a token that cannot read them cannot claim them. */
export async function readAccount(token: string, wabaId: string, fetchImpl: typeof fetch): Promise<{ ok: true; name: string; numbers: FoundNumber[] } | { ok: false; reason: string | null }> {
  const [account, phones] = await Promise.all([
    ask([token], `${wabaId}?fields=id,name`, { headers: bearer(token) }, fetchImpl),
    ask([token], `${wabaId}/phone_numbers?fields=id,display_phone_number,status&limit=100`, { headers: bearer(token) }, fetchImpl),
  ]);
  if (!account.ok) return account;
  if (!phones.ok) return phones;
  const numbers = (Array.isArray(phones.body.data) ? phones.body.data : []).flatMap((n: any): FoundNumber[] => {
    const phone = `+${String(n?.display_phone_number ?? "").replace(/\D/g, "")}`;
    return /^\d{5,30}$/.test(String(n?.id)) && /^\+[1-9]\d{6,14}$/.test(phone) ? [{ phoneNumberId: String(n.id), phone, pending: n.status === "PENDING" }] : [];
  });
  return { ok: true, name: typeof account.body.name === "string" ? account.body.name.slice(0, 200) : "", numbers };
}

/** Sends this account's messages and statuses to the webhook of the app the token belongs to. */
export const subscribeApp = (token: string, wabaId: string, fetchImpl: typeof fetch) =>
  ask([token], `${wabaId}/subscribed_apps`, { method: "POST", headers: bearer(token) }, fetchImpl);

export const unsubscribeApp = (token: string, wabaId: string, fetchImpl: typeof fetch) =>
  ask([token], `${wabaId}/subscribed_apps`, { method: "DELETE", headers: bearer(token) }, fetchImpl);

/** A new number cannot send until it is registered with a PIN, and Meta takes that only through its API. */
export const registerNumber = (token: string, phoneNumberId: string, pin: string, fetchImpl: typeof fetch) =>
  ask(
    [token],
    `${phoneNumberId}/register`,
    { method: "POST", headers: { ...bearer(token), "content-type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", pin }) },
    fetchImpl,
  );

/** How many people this business may write to first in 24 hours. Null when Meta does not say; Infinity when there is no limit. */
export async function readDailyLimit(sender: { token: string; phoneNumberId: string }, fetchImpl: typeof fetch): Promise<number | null> {
  const answer = await ask([sender.token], `${sender.phoneNumberId}?fields=whatsapp_business_manager_messaging_limit`, { headers: bearer(sender.token) }, fetchImpl);
  const tier = answer.ok ? String(answer.body.whatsapp_business_manager_messaging_limit ?? "") : "";
  if (tier === "TIER_UNLIMITED") return Infinity;
  const [, amount, thousands] = /^TIER_(\d+)(K?)$/.exec(tier) ?? [];
  return amount ? Number(amount) * (thousands ? 1000 : 1) : null;
}
