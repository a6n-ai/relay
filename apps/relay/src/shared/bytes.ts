/** Stored mail for people to read. A GB is 1,000,000,000 bytes, as it is billed. */
export function formatStorage(bytes: number | null): string {
  if (bytes === null) return "Not measured yet";
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.ceil(bytes / 1e3)} KB`;
}
