import type { NotificationEngine, SessionContext } from "./types";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

async function ids(req: Request): Promise<string[] | undefined | null> {
  const text = await req.text();
  if (!text) return undefined;
  try {
    const v: unknown = JSON.parse(text);
    const raw = v && typeof v === "object" ? (v as { publicIds?: unknown }).publicIds : undefined;
    if (raw === undefined) return undefined;
    return Array.isArray(raw) && raw.length <= 100 && raw.every((x) => typeof x === "string") ? (raw as string[]) : null;
  } catch {
    return null;
  }
}

/**
 * GET lists the signed-in account's feed, POST marks read (the given ids, or all), DELETE archives (the given ids, or all).
 * The account comes only from `getSession`, never from the request, and a caller can only touch rows it can see.
 */
export function createNotificationsHandler<TEvent extends string, TStmt>(
  engine: NotificationEngine<TEvent, TStmt>,
  getSession: (req: Request) => Promise<SessionContext | null>,
): (req: Request) => Promise<Response> {
  return async (req) => {
    const session = await getSession(req);
    if (!session) return json({ error: "Unauthorized" }, 401);
    if (req.method === "GET") {
      const url = new URL(req.url);
      const limit = url.searchParams.get("limit");
      return json(await engine.feed(session, { cursor: url.searchParams.get("cursor"), limit: limit ? Number(limit) : undefined }));
    }
    if (req.method === "POST" || req.method === "DELETE") {
      const publicIds = await ids(req);
      if (publicIds === null) return json({ error: "publicIds must be a list of at most 100 ids" }, 400);
      if (req.method === "POST") return json({ marked: await engine.markRead(session, publicIds) });
      const n = await engine.archive(session, publicIds);
      return json({ cleared: n, archived: n });
    }
    return json({ error: "Method not allowed" }, 405);
  };
}
