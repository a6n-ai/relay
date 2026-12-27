// Turns Tiffin Grab's own list rows into rows Relay's import takes. No I/O here, so it can be tested without real people.
export type SourceList = { id: string; name: string; consent_source: string; consent_at: number; consent_note: string | null };
export type SourceMember = { list_id: string; email: string | null; phone: string | null; name: string | null; created_at: number };
export type SourceBlock = { address: string; scope: string };
export type ImportRow = { email?: string; phone?: string; firstName?: string; lastName?: string; consentAt?: number };
export type Totals = { added: number; existing: number; suppressed: number; conflicts: number };
export type Plan = {
  lists: { list: SourceList; rows: ImportRow[] }[];
  /** Phones left out because two or more emails share them, or because the person has a newer one. */
  sharedPhones: number;
  olderPhones: number;
  badPhones: number;
  /** Rows with neither an email nor a usable phone. */
  unreachable: number;
};

const NAME_MAX = 80;
const emailOf = (m: SourceMember) => m.email?.trim().toLowerCase() || undefined;

// Tiffin Grab is in Canada, so a bare 10-digit number is +1. Anything else needs its own country code.
export function phoneOf(raw: string | null): string | undefined {
  const text = (raw ?? "").replace(/[\s().-]/g, "");
  if (/^\+[1-9]\d{6,14}$/.test(text)) return text;
  const local = text.replace(/^1(?=\d{10}$)/, "");
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(local) ? `+1${local}` : undefined;
}

export function planLists(lists: SourceList[], members: SourceMember[]): Plan {
  // Relay keeps one phone per person and one person per phone. A row that breaks this is refused whole, which would lose the email too.
  const newest = new Map<string, { phone: string; at: number }>();
  const owners = new Map<string, Set<string>>();
  let badPhones = 0;
  for (const m of members) {
    const email = emailOf(m);
    const phone = phoneOf(m.phone);
    if (m.phone?.trim() && !phone) badPhones += 1;
    if (!email || !phone) continue;
    owners.set(phone, (owners.get(phone) ?? new Set()).add(email));
    const saved = newest.get(email);
    if (!saved || m.created_at > saved.at) newest.set(email, { phone, at: m.created_at });
  }
  const shared = new Set([...owners].filter(([, emails]) => emails.size > 1).map(([phone]) => phone));
  let olderPhones = 0;
  let unreachable = 0;

  const rowOf = (list: SourceList, m: SourceMember): ImportRow | null => {
    const email = emailOf(m);
    let phone = phoneOf(m.phone);
    if (phone && shared.has(phone)) phone = undefined;
    if (email && phone && newest.get(email)?.phone !== phone) {
      olderPhones += 1;
      phone = undefined;
    }
    if (!email && !phone) {
      unreachable += 1;
      return null;
    }
    const [first = "", ...rest] = (m.name ?? "").trim().split(/\s+/);
    return {
      email,
      phone,
      firstName: first.slice(0, NAME_MAX) || undefined,
      lastName: rest.join(" ").slice(0, NAME_MAX) || undefined,
      // The list's yes was for email. WhatsApp needs its own, so none is set here.
      consentAt: email ? list.consent_at : undefined,
    };
  };

  return {
    lists: lists.map((list) => ({ list, rows: members.filter((m) => m.list_id === list.id).flatMap((m) => rowOf(list, m) ?? []) })),
    sharedPhones: shared.size,
    olderPhones,
    badPhones,
    unreachable,
  };
}

// Tiffin Grab names a list it made from a customer group "Customer group · X", and one for people given coins "X coins cga_…".
export function relayName(name: string): string {
  const group = /^Customer group · (.+)$/.exec(name);
  if (group) return `${group[1].trim()} (customer group)`;
  const coins = /^(.+?) coins cga_\S+$/.exec(name);
  return coins ? `${coins[1]} (got coins)` : name;
}

// Relay already holds most lists, empty, some still under the name Tiffin Grab gave them.
export function findSegment(name: string, inRelay: Map<string, string>): { id: string; rename: boolean } | null {
  const renamed = inRelay.get(relayName(name));
  if (renamed) return { id: renamed, rename: false };
  const old = inRelay.get(name);
  return old ? { id: old, rename: true } : null;
}

// Stops first, so nobody who opted out is ever in Relay without their block.
export function missingBlocks(blocks: SourceBlock[], held: Set<string>): { email: string; stream?: "marketing" }[] {
  const everything = new Set(blocks.filter((b) => b.scope !== "marketing").map((b) => b.address.trim().toLowerCase()));
  const all = new Set(blocks.map((b) => b.address.trim().toLowerCase()));
  return [...all].filter((email) => !held.has(email)).map((email) => (everything.has(email) ? { email } : { email, stream: "marketing" }));
}

export function chunks<T>(rows: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));
}

/** Null when every row sent is accounted for and none was refused. */
export function problemWith(sent: number, t: Totals): string | null {
  const counted = t.added + t.existing + t.suppressed + t.conflicts;
  if (counted !== sent) return `sent ${sent} rows but Relay counted ${counted}`;
  return t.conflicts > 0 ? `${t.conflicts} rows did not match the contact Relay already has` : null;
}
