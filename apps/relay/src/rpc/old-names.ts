// Segments were called lists. The deployed TiffinGrab and Gharka still use these campaign fields,
// so the binding takes and answers both. Delete this file once both run an SDK with segments.
type Named = { segmentIds: string[] };

export const withOldNames = <T extends Named>(campaign: T): T & { listIds: string[] } => ({ ...campaign, listIds: campaign.segmentIds });

export function fromOldNames(input: unknown): unknown {
  if (typeof input !== "object" || input === null) return input;
  const { listIds, ...rest } = input as Record<string, unknown>;
  return {
    ...rest,
    ...(listIds === undefined ? {} : { segmentIds: listIds }),
    ...(rest.audienceKind === "lists" ? { audienceKind: "segments" } : {}),
  };
}
