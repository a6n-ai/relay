type Resinfo = { method: string; result: string; props: Map<string, string> };

const domainOf = (address: string) => address.slice(address.lastIndexOf("@") + 1).trim().toLowerCase();

// RFC 8601: comments are in parentheses (they nest) and values may be quoted, and a `;` inside either is not a separator.
function resinfos(header: string): Resinfo[] {
  let text = header;
  for (let prev = ""; prev !== text; ) {
    prev = text;
    text = text.replace(/\([^()]*\)/g, " ");
  }
  const segments: string[] = [];
  let current = "";
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    if (ch === ";" && !quoted) {
      segments.push(current);
      current = "";
    } else current += ch;
  }
  segments.push(current);
  const out: Resinfo[] = [];
  for (const segment of segments.slice(1)) {
    const [head, ...rest] = segment.trim().match(/(?:[^\s"]|"[^"]*")+/g) ?? [];
    const method = /^([a-z0-9-]+)=([a-z]+)$/i.exec(head ?? "");
    if (!method) continue;
    const props = new Map<string, string>();
    for (const token of rest) {
      const prop = /^([a-z]+\.[a-z0-9-]+)=(.*)$/i.exec(token);
      if (prop) props.set(prop[1].toLowerCase(), prop[2].replace(/^"|"$/g, "").replace(/^.*@/, "").toLowerCase());
    }
    out.push({ method: method[1].toLowerCase(), result: method[2].toLowerCase(), props });
  }
  return out;
}

// True when the receiving server vouches that the From address was not forged: a DMARC, DKIM or SPF pass bound to the From domain
// (or a parent of it). The caller must pass only the header its own receiver added, since any sender can write one too.
export function senderAuthenticated(authResults: string | null, fromEmail: string | null): boolean {
  if (!authResults || !fromEmail) return false;
  const results = resinfos(authResults);
  if (results.some((r) => r.method === "dmarc" && r.result === "fail")) return false;
  const from = domainOf(fromEmail);
  const covers = (authDomain: string | undefined) => !!authDomain && (from === authDomain || from.endsWith(`.${authDomain}`));
  return results.some(
    (r) =>
      r.result === "pass" &&
      ((r.method === "dmarc" && covers(r.props.get("header.from"))) ||
        (r.method === "dkim" && covers(r.props.get("header.d"))) ||
        (r.method === "spf" && covers(r.props.get("smtp.mailfrom")))),
  );
}
