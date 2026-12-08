import type { AudienceValue } from "./audience-builder";

/** A cleared filter leaves no rule behind, so nothing empty is saved. */
export function withSegment(value: AudienceValue, patch: NonNullable<AudienceValue["segment"]>): AudienceValue {
  const segment = { ...value.segment, ...patch };
  const hasRule = Object.values(segment).some((rule) => rule !== undefined);
  return { ...value, segment: hasRule ? segment : undefined };
}

export function setLists(selected: string[], ids: string[], on: boolean): string[] {
  const next = new Set(selected);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return [...next];
}
