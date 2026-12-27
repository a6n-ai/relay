import { csvCell, membersCsvHeader, parseContactsCsv } from "../core/csv";
import { decodeCursor } from "../core/cursor";
import { clientFor } from "../do/client";
import type { ImportResult, SegmentInput } from "../do/segments";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { MEMBERS_IMPORT_MAX } from "../shared/limits";
import type { MemberInput } from "../shared/schemas";
import { type SegmentView, type MemberView } from "../shared/views";
import { audit, owned, type Principal } from "./principal";
import { ownApp, ownWritableApp } from "./apps";

const ownedSegment = async (env: Env, p: Principal, segmentId: string): Promise<SegmentView> => owned(p, await clientFor(env, p.workspaceId).getSegment(p.workspaceId, segmentId));

// A console principal has no segment ids of its own here: this read is for API keys.
export async function getSegment(env: Env, p: Principal, segmentId: string): Promise<SegmentView> {
  if (p.appId === null) throw new RelayError("not found");
  return ownedSegment(env, p, segmentId);
}

// Lets a link that names only the segment find its app in one read.
export const segmentAppId = async (env: Env, p: Principal, segmentId: string): Promise<string> => (await ownedSegment(env, p, segmentId)).appId;

export async function listSegments(env: Env, p: Principal, appId: string): Promise<SegmentView[]> {
  await ownApp(env, p, appId);
  return clientFor(env, p.workspaceId).listSegments(p.workspaceId, appId);
}

export async function createSegment(env: Env, p: Principal, appId: string, input: SegmentInput): Promise<SegmentView> {
  await ownWritableApp(env, p, appId);
  const segment = await clientFor(env, p.workspaceId).createSegment(p.workspaceId, appId, input);
  await audit(env, p, "segment.create", segment.id, { appId });
  return segment;
}

export async function updateSegment(env: Env, p: Principal, id: string, patch: Partial<SegmentInput>): Promise<SegmentView> {
  await ownedSegment(env, p, id);
  const segment = await clientFor(env, p.workspaceId).updateSegment(p.workspaceId, id, patch);
  await audit(env, p, "segment.update", id);
  return segment;
}

export async function deleteSegment(env: Env, p: Principal, id: string): Promise<void> {
  await ownedSegment(env, p, id);
  await clientFor(env, p.workspaceId).deleteSegment(p.workspaceId, id);
  await audit(env, p, "segment.delete", id);
}

export async function listMembers(
  env: Env,
  p: Principal,
  segmentId: string,
  cursor?: string,
  q?: string,
): Promise<{ rows: MemberView[]; nextCursor: string | null }> {
  await ownedSegment(env, p, segmentId);
  if (cursor !== undefined && !decodeCursor(cursor)) throw new RelayError("invalid cursor");
  const page = await clientFor(env, p.workspaceId).listMembers(p.workspaceId, segmentId, cursor, q?.trim() || undefined);
  return { rows: page.rows, nextCursor: page.nextCursor };
}

// Addresses never reach the audit row; the segment id is the only target.
export async function addMember(env: Env, p: Principal, segmentId: string, input: MemberInput) {
  await ownedSegment(env, p, segmentId);
  const outcome = await clientFor(env, p.workspaceId).addMember(p.workspaceId, segmentId, input);
  if (outcome === "added") await audit(env, p, "segment.member.add", segmentId);
  return outcome;
}

export async function removeMember(env: Env, p: Principal, segmentId: string, memberId: string): Promise<void> {
  await ownedSegment(env, p, segmentId);
  await clientFor(env, p.workspaceId).removeMember(p.workspaceId, segmentId, memberId);
  await audit(env, p, "segment.member.remove", memberId, { segmentId });
}

async function importRows<E extends Record<string, number>>(env: Env, p: Principal, segmentId: string, rows: MemberInput[], extra = {} as E) {
  await ownedSegment(env, p, segmentId);
  const result = await clientFor(env, p.workspaceId).importMembers(p.workspaceId, segmentId, rows);
  const counts = { ...result, ...extra };
  await audit(env, p, "segment.import", segmentId, counts);
  return counts;
}

/** Makes the segment hold exactly these people, for a group another app keeps, such as Tiffin Grab's customer groups. */
export async function replaceMembers(env: Env, p: Principal, segmentId: string, rows: MemberInput[]) {
  await ownedSegment(env, p, segmentId);
  const { added, existing, suppressed, conflicts, removed } = await clientFor(env, p.workspaceId).replaceMembers(p.workspaceId, segmentId, rows);
  const result = { added, existing, suppressed, conflicts, removed };
  // Most syncs change nothing, and an audit row for each would bury the ones that did.
  if (result.added || result.removed) await audit(env, p, "segment.replace", segmentId, result);
  return result;
}

export function importMembers(env: Env, p: Principal, segmentId: string, rows: MemberInput[]) {
  if (rows.length > MEMBERS_IMPORT_MAX) throw new RelayError("invalid input");
  return importRows(env, p, segmentId, rows);
}

// Parser errors carry fixed messages, so they go out as 400 as they are.
export async function importCsv(
  env: Env,
  p: Principal,
  input: { segmentId: string; csv: string; whatsappAgreed?: boolean },
): Promise<ImportResult & { invalid: number; duplicates: number }> {
  let parsed: ReturnType<typeof parseContactsCsv>;
  try {
    parsed = parseContactsCsv(input.csv);
  } catch (err) {
    throw new RelayError("invalid input", 400, err instanceof Error ? err.message : "invalid csv");
  }
  // A file with no date column: the person importing says everyone in it agreed. A date in the file still wins.
  const now = Date.now();
  const rows = input.whatsappAgreed ? parsed.rows.map((r) => (r.phone ? { ...r, whatsappConsentAt: r.whatsappConsentAt ?? now } : r)) : parsed.rows;
  return importRows(env, p, input.segmentId, rows, { invalid: parsed.invalid, duplicates: parsed.duplicates });
}

const isoDate = (at: number | null): string => (at === null ? "" : new Date(at).toISOString());

const memberCsvLine = (m: MemberView): string =>
  [
    m.email ?? "",
    m.firstName ?? "",
    m.lastName ?? "",
    m.source,
    isoDate(m.consentAt),
    new Date(m.createdAt).toISOString(),
    m.state ?? "",
    m.optedOut.join(";"),
    m.phone ?? "",
    isoDate(m.whatsappConsentAt),
  ]
    .map(csvCell)
    .join(",") + "\n";

// The first page is read before the stream starts, so a missing segment is a 404 and not an empty file.
// onOpen runs once, when the download starts, and is where the caller writes its audit row.
async function membersCsvResponse(
  env: Env,
  workspaceId: string,
  segmentId: string,
  onOpen: () => Promise<void>,
  missing: () => Error,
): Promise<Response> {
  const client = clientFor(env, workspaceId);
  let pending: { rows: MemberView[]; next: string | null } | null = await client.exportMembers(workspaceId, segmentId, null);
  if (!pending) throw missing();
  const encoder = new TextEncoder();
  let headerSent = false;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!headerSent) {
        headerSent = true;
        await onOpen();
        controller.enqueue(encoder.encode(`${membersCsvHeader}\n`));
        return;
      }
      if (pending === null) {
        controller.close();
        return;
      }
      const page: { rows: MemberView[]; next: string | null } = pending;
      // Always enqueue, even an empty page, so the stream keeps pulling.
      controller.enqueue(encoder.encode(page.rows.map(memberCsvLine).join("")));
      if (page.next === null) {
        pending = null;
        return;
      }
      let following: { rows: MemberView[]; next: string | null } | null;
      try {
        following = await client.exportMembers(workspaceId, segmentId, page.next);
      } catch (err) {
        // Errors the runtime would swallow must still fail the download, not end it as a short file.
        controller.error(err);
        return;
      }
      if (!following) {
        controller.error(missing());
        return;
      }
      pending = following;
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${segmentId}.csv"`,
      "cache-control": "no-store",
    },
  });
}

// The first page is read before the stream starts, so a missing segment is a 404 and not an empty file.
export async function exportMembers(env: Env, p: Principal, segmentId: string): Promise<Response> {
  await ownedSegment(env, p, segmentId);
  return membersCsvResponse(
    env,
    p.workspaceId,
    segmentId,
    () => audit(env, p, "segment.export", segmentId),
    () => new RelayError("not found"),
  );
}
