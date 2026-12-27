/** A display name as first and last name, cut to what a contact can hold. */
export function splitName(name: string | null): { firstName?: string; lastName?: string } {
  const [first, ...rest] = (name ?? "").trim().split(/\s+/);
  return { firstName: first?.slice(0, 80) || undefined, lastName: rest.join(" ").slice(0, 80) || undefined };
}
