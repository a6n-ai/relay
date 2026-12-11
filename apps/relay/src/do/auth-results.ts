const domainOf = (address: string) => address.slice(address.lastIndexOf("@") + 1).trim().toLowerCase();
const param = (segment: string, name: string) => new RegExp(`\\b${name}=([^\\s;]+)`, "i").exec(segment)?.[1]?.replace(/^.*@/, "").toLowerCase();

// True when the receiving server vouches that the From address was not forged: a DMARC pass, or a DKIM or SPF pass for the From domain
// (or a parent of it). An absent or non-passing verdict is false, so the caller treats the sender as unproven.
export function senderAuthenticated(authResults: string | null, fromEmail: string | null): boolean {
  if (!authResults || !fromEmail) return false;
  const segments = authResults.split(";").map((s) => s.trim());
  if (segments.some((s) => /^dmarc=fail\b/i.test(s))) return false;
  if (segments.some((s) => /^dmarc=pass\b/i.test(s))) return true;
  const from = domainOf(fromEmail);
  const covers = (authDomain: string | undefined) => !!authDomain && (from === authDomain || from.endsWith(`.${authDomain}`));
  return segments.some(
    (s) => (/^dkim=pass\b/i.test(s) && covers(param(s, "header\\.d"))) || (/^spf=pass\b/i.test(s) && covers(param(s, "smtp\\.mailfrom"))),
  );
}
