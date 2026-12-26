import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { IMAGE_MAX_BYTES } from "../shared/limits";
import { audit, type Principal } from "./principal";

const starts = (bytes: Uint8Array, signature: number[], at = 0) => signature.every((byte, i) => bytes[at + i] === byte);

// Read from the bytes, not from what the browser claims. No SVG: it can carry scripts, and email apps drop it.
function imageType(bytes: Uint8Array): { ext: string; type: string } | null {
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { ext: "png", type: "image/png" };
  if (starts(bytes, [0xff, 0xd8, 0xff])) return { ext: "jpg", type: "image/jpeg" };
  if (starts(bytes, [0x47, 0x49, 0x46, 0x38])) return { ext: "gif", type: "image/gif" };
  if (starts(bytes, [0x52, 0x49, 0x46, 0x46]) && starts(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return { ext: "webp", type: "image/webp" };
  return null;
}

/** Stores an image for use in emails. It is public and never deleted, because sent emails keep pointing at it. */
export async function uploadImage(env: Env, p: Principal, file: Blob): Promise<{ url: string }> {
  if (file.size > IMAGE_MAX_BYTES) throw new RelayError("image too large");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const image = imageType(bytes);
  if (!image) throw new RelayError("not an image");
  const name = `${crypto.randomUUID().replaceAll("-", "")}.${image.ext}`;
  await env.IMAGES.put(name, bytes, { httpMetadata: { contentType: image.type }, customMetadata: { workspaceId: p.workspaceId } });
  await audit(env, p, "image.upload", name);
  return { url: new URL(`/i/${name}`, env.BETTER_AUTH_URL).href };
}

const NAME = /^[0-9a-f]{32}\.(png|jpg|gif|webp)$/;

export async function serveImage(env: Env, name: string): Promise<Response> {
  const object = NAME.test(name) ? await env.IMAGES.get(name) : null;
  if (!object) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(object.body, {
    headers: {
      "content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
      // A name is random and never reused.
      "cache-control": "public, max-age=31536000, immutable",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
      "cross-origin-resource-policy": "cross-origin",
      etag: object.httpEtag,
    },
  });
}
