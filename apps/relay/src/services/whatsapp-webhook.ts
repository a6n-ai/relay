import { readBytes } from "../api/route";
import { constantTimeEqual, hmacSha256Verify } from "../core/crypto";
import { describeError } from "../core/log";
import { parseWhatsAppWebhook, templateAccounts } from "../core/whatsapp/events";
import type { Env } from "../env";
import { codeOf } from "../shared/errors";

// Meta sends webhooks of up to 3 MB.
const MAX_BYTES = 3 * 1024 * 1024;
const encoder = new TextEncoder();
const refuse = (error: string, status: number) => Response.json({ error }, { status });

export async function verifyWhatsAppChallenge(env: Env, request: Request): Promise<Response> {
  const expected = env.WHATSAPP_VERIFY_TOKEN;
  if (!expected) return refuse("not configured", 503);
  const q = new URL(request.url).searchParams;
  const challenge = q.get("hub.challenge");
  if (q.get("hub.mode") !== "subscribe" || !challenge) return refuse("forbidden", 403);
  if (!constantTimeEqual(encoder.encode(expected), encoder.encode(q.get("hub.verify_token") ?? ""))) return refuse("forbidden", 403);
  return new Response(challenge, { headers: { "content-type": "text/plain" } });
}

export async function receiveWhatsAppWebhook(env: Env, request: Request): Promise<Response> {
  if (!env.WHATSAPP_APP_SECRET) return refuse("not configured", 503);
  let raw: Uint8Array<ArrayBuffer>;
  try {
    raw = (await readBytes(request, MAX_BYTES)) ?? new Uint8Array();
  } catch (err) {
    if (codeOf(err) === "body too large") return refuse("body too large", 413);
    throw err;
  }
  const hex = /^sha256=([0-9a-f]{64})$/i.exec(request.headers.get("x-hub-signature-256") ?? "")?.[1];
  if (!hex) return refuse("invalid signature", 403);
  const signature = Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));
  if (!(await hmacSha256Verify(env.WHATSAPP_APP_SECRET, signature, raw))) return refuse("invalid signature", 403);

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    console.warn("whatsapp webhook: signed body is not JSON");
  }
  try {
    for (const job of parseWhatsAppWebhook(body)) await env.WHATSAPP_EVENTS.send(job);
    // Meta's list can lag behind its own webhook.
    for (const wabaId of templateAccounts(body)) await env.WHATSAPP_EVENTS.send({ kind: "templates", wabaId }, { delaySeconds: 10 });
  } catch (err) {
    // Meta retries for up to 7 days; parts already queued are recognised as duplicates.
    console.error("whatsapp webhook: enqueue failed", describeError(err));
    return refuse("queue_failed", 503);
  }
  return Response.json({ ok: true });
}
