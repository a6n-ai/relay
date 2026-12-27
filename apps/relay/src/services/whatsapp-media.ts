import { contentDisposition, downloadResponse, safeDownloadName } from "../core/download";
import type { WhatsAppMediaJob } from "../core/jobs";
import { ownedBy, r2Keys } from "../core/r2-keys";
import { downloadMedia, inlineType } from "../core/whatsapp/media";
import { clientFor } from "../do/client";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { allows } from "../shared/permissions";
import { newId } from "../shared/ids";
import { whatsappFileRule } from "../shared/whatsapp";
import type { KeyPrincipal, Principal } from "./principal";
import { loadWhatsAppSender, whatsappAccess } from "./whatsapp-numbers";

// Meta keeps a file for 7 days. False: try again later.
export async function storeWhatsAppMedia(env: Env, job: WhatsAppMediaJob, last: boolean, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const { workspaceId, messageId } = job;
  const stub = clientFor(env, workspaceId);
  const media = await stub.findWhatsAppMedia(workspaceId, messageId);
  if (!media?.metaMediaId || media.status !== "pending") return true;
  const sender = await loadWhatsAppSender(env, workspaceId, media.numberId);
  const file = sender ? await downloadMedia(sender, media.metaMediaId, fetchImpl) : ({ kind: "gone", reason: "number not connected" } as const);
  if (file.kind === "file") {
    const key = r2Keys.whatsappMedia(workspaceId, messageId);
    const sized = new FixedLengthStream(file.size);
    // A cut-off download fails both, so half a file is never kept.
    await Promise.all([file.body.pipeTo(sized.writable), env.MAIL.put(key, sized.readable)]);
    await stub.settleWhatsAppMedia(workspaceId, messageId, { key, size: file.size });
    return true;
  }
  if (file.kind === "retry" && !last) {
    console.warn("whatsapp-media: download failed, retrying", messageId, file.reason);
    return false;
  }
  console.error("whatsapp-media: file unavailable", messageId, file.reason);
  await stub.settleWhatsAppMedia(workspaceId, messageId, null);
  return true;
}

export async function whatsappFile(env: Env, p: Principal, messageId: string, request: Request): Promise<Response> {
  if (!allows(p.grants ?? [], { whatsapp: ["read"] })) throw new RelayError("forbidden");
  const [access, media] = await Promise.all([whatsappAccess(env, p), clientFor(env, p.workspaceId).findWhatsAppMedia(p.workspaceId, messageId)]);
  if (!media || (access !== "all" && !access.includes(media.numberId))) throw new RelayError("not found");
  return serveFile(env, p.workspaceId, media, request);
}

export async function whatsappFileForApp(env: Env, p: KeyPrincipal, messageId: string, request: Request): Promise<Response> {
  const media = await clientFor(env, p.workspaceId).findWhatsAppMedia(p.workspaceId, messageId);
  if (!media || media.appId !== p.appId) throw new RelayError("not found");
  return serveFile(env, p.workspaceId, media, request);
}

type StoredFile = { kind: string; key: string | null; contentType: string; filename: string | null };

async function serveFile(env: Env, workspaceId: string, media: StoredFile, request: Request): Promise<Response> {
  if (!media.key || !ownedBy(workspaceId, media.key)) throw new RelayError("not found");
  const name = safeDownloadName(media.filename ?? "", `whatsapp-${media.kind}`);
  const type = inlineType(media.contentType);
  if (!type) {
    const object = await env.MAIL.get(media.key);
    if (!object) throw new RelayError("not found");
    return downloadResponse(object.body, object.size, name);
  }

  // Safari plays audio and video only from a server that answers byte ranges.
  const asked = request.headers.has("range");
  const object = (asked ? await env.MAIL.get(media.key, { range: request.headers }).catch(() => null) : null) ?? (await env.MAIL.get(media.key));
  if (!object) throw new RelayError("not found");
  const range = asked && object.range && "offset" in object.range ? { offset: object.range.offset ?? 0, length: object.range.length ?? object.size - (object.range.offset ?? 0) } : null;
  const partial = range && range.length < object.size ? range : null;
  return new Response(object.body, {
    status: partial ? 206 : 200,
    headers: {
      "Content-Type": type,
      "Content-Disposition": contentDisposition(name, "inline"),
      "Content-Length": String(partial ? partial.length : object.size),
      ...(partial ? { "Content-Range": `bytes ${partial.offset}-${partial.offset + partial.length - 1}/${object.size}` } : {}),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// Keeps a file to send later by its ID. The body goes straight to storage, so its length must be known.
export async function uploadWhatsAppFile(env: Env, owner: { workspaceId: string; appId: string }, request: Request) {
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const size = Number(request.headers.get("content-length"));
  const rule = whatsappFileRule(contentType);
  if (!rule) throw new RelayError("whatsapp_file_type");
  if (!request.body || !Number.isSafeInteger(size) || size <= 0) throw new RelayError("invalid input");
  if (size > rule.max) throw new RelayError("whatsapp_file_too_large");
  const { workspaceId, appId } = owner;
  const id = newId("wup");
  const r2Key = r2Keys.whatsappMedia(workspaceId, id);
  const named = new URL(request.url).searchParams.get("filename");
  const stub = clientFor(env, workspaceId);
  await stub.addWhatsAppUpload(workspaceId, { id, appId, kind: rule.kind, contentType, size, r2Key, filename: named ? safeDownloadName(named, "file") : null });
  try {
    const sized = new FixedLengthStream(size);
    await Promise.all([request.body.pipeTo(sized.writable), env.MAIL.put(r2Key, sized.readable)]);
  } catch (err) {
    await stub.dropWhatsAppUpload(workspaceId, id);
    throw err;
  }
  return { mediaId: id, type: rule.kind, size };
}
