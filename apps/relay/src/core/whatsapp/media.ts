import { GRAPH_URL } from "./graph";

const LOOKUP_TIMEOUT_MS = 20_000;
// Meta's largest file is a 100 MB document.
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;
const MAX_BYTES = 100 * 1024 * 1024;

export type MediaDownload = { kind: "file"; body: ReadableStream<Uint8Array>; size: number } | { kind: "gone" | "retry"; reason: string };

// The access token goes only where Meta serves files.
const isMetaHost = (url: URL) => url.protocol === "https:" && /(^|\.)(fbsbx\.com|facebook\.com|fbcdn\.net|whatsapp\.net)$/.test(url.hostname);

export async function downloadMedia(
  cfg: { token: string; phoneNumberId: string },
  metaMediaId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<MediaDownload> {
  const headers = { authorization: `Bearer ${cfg.token}` };
  try {
    const lookup = await fetchImpl(`${GRAPH_URL}/${metaMediaId}?phone_number_id=${cfg.phoneNumberId}`, { headers, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
    if (!lookup.ok) {
      await lookup.body?.cancel();
      // Meta answers 400 or 404 for a file it no longer has; a token problem (401, 403) can be put right.
      return { kind: lookup.status === 400 || lookup.status === 404 ? "gone" : "retry", reason: `lookup HTTP ${lookup.status}` };
    }
    const { url: link } = (await lookup.json()) as { url?: unknown };
    const url = typeof link === "string" && URL.canParse(link) ? new URL(link) : null;
    if (!url || !isMetaHost(url)) return { kind: "retry", reason: "unexpected file address" };

    // A redirect could carry the token elsewhere, so it is not followed.
    const file = await fetchImpl(url.href, { headers, redirect: "manual", signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    const size = Number(file.headers.get("content-length"));
    if (file.status !== 200 || !file.body || !Number.isSafeInteger(size) || size <= 0) {
      await file.body?.cancel();
      return { kind: "retry", reason: `file HTTP ${file.status}` };
    }
    if (size > MAX_BYTES) {
      await file.body.cancel();
      return { kind: "gone", reason: "file too large" };
    }
    return { kind: "file", body: file.body, size };
  } catch {
    return { kind: "retry", reason: "no answer from Meta" };
  }
}

// Shown in the page. SVG and anything else that could run stays out; those files are downloads.
const INLINE_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif",
  "audio/aac", "audio/amr", "audio/mpeg", "audio/mp4", "audio/ogg",
  "video/mp4", "video/3gpp",
]);

export function inlineType(contentType: string): string | null {
  const media = contentType.split(";")[0].trim().toLowerCase();
  return INLINE_TYPES.has(media) ? media : null;
}
