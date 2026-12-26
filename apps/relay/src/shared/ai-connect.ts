// An AI client's request reaches /sign-in and /connect as signed query parameters. After sign-in the request is asked again from the start,
// without the parts the server added, so it is signed afresh for the person who just signed in.
const ADDED = ["sig", "exp", "redirect", "error"];

export function aiRequestTarget(search: string): string | null {
  const params = new URLSearchParams(search);
  if (!params.has("client_id") || !params.has("response_type")) return null;
  for (const key of [...params.keys()]) if (ADDED.includes(key) || key.startsWith("ba_")) params.delete(key);
  return `/api/auth/oauth2/authorize?${params}`;
}
