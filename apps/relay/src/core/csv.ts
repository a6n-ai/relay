import { memberInput, type MemberInput } from "../shared/schemas";
import { RelayError } from "../shared/errors";

type ParsedContacts = { rows: MemberInput[]; invalid: number; duplicates: number };

const MAX_RECORDS = 10_001; // header + 10,000 data rows
const CONSENT_DATE = /^\d{4}-\d{2}-\d{2}/;

// RFC 4180: quoted fields, "" escapes, CRLF or LF. Blank lines are dropped. An unterminated quote runs to end of file.
function records(text: string): string[][] {
  const out: string[][] = [];
  const push = (r: string[]) => {
    if (r.length === 1 && r[0].trim() === "") return;
    if (out.length === MAX_RECORDS) throw new RelayError("too many rows");
    out.push(r);
  };
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    push(row);
  }
  return out;
}

// NaN fails memberInput's z.number(), so an unparseable or out-of-range date makes the row invalid.
const dateCell = (text: string): number | undefined => (text === "" ? undefined : CONSENT_DATE.test(text) ? Date.parse(text) : NaN);

export function parseContactsCsv(text: string): ParsedContacts {
  const [header = [], ...body] = records(text);
  const columns = header.map((h) => h.trim().toLowerCase());
  const at = (name: string) => columns.indexOf(name);
  const emailAt = at("email");
  const phoneAt = at("phone");
  if (emailAt < 0 && phoneAt < 0) throw new RelayError("missing email column");
  const cell = (r: string[], i: number) => (i < 0 ? "" : (r[i] ?? "").trim());
  const firstAt = at("first_name");
  const lastAt = at("last_name");
  const nameAt = at("name");
  const consentAt = at("consent_at");
  const whatsappAt = at("whatsapp_consent_at");

  const rows: MemberInput[] = [];
  const seen = new Set<string>();
  let invalid = 0;
  let duplicates = 0;
  for (const r of body) {
    let firstName = cell(r, firstAt);
    let lastName = cell(r, lastAt);
    if (!firstName && !lastName && nameAt >= 0) {
      const full = cell(r, nameAt);
      const space = full.indexOf(" ");
      if (space < 0) firstName = full;
      else {
        firstName = full.slice(0, space);
        lastName = full.slice(space + 1).trim();
      }
    }
    const parsed = memberInput.safeParse({
      email: cell(r, emailAt).toLowerCase() || undefined,
      // Our own export puts a quote before the +, so a spreadsheet does not read it as a formula.
      phone: cell(r, phoneAt).replace(/^'/, "") || undefined,
      firstName: firstName || undefined,
      lastName: lastName || undefined,
      consentAt: dateCell(cell(r, consentAt)),
      whatsappConsentAt: dateCell(cell(r, whatsappAt)),
    });
    if (!parsed.success) {
      invalid += 1;
      continue;
    }
    const keys = [parsed.data.email, parsed.data.phone].filter((k) => k !== undefined);
    if (keys.some((k) => seen.has(k))) {
      duplicates += 1;
      continue;
    }
    for (const k of keys) seen.add(k);
    rows.push(parsed.data);
  }
  return { rows, invalid, duplicates };
}

// A leading = + - @ tab or CR would run as a formula in a spreadsheet; the quote makes the cell plain text.
const FORMULA_START = /^\s*[=+\-@\t\r]/;

export function csvCell(v: string): string {
  const safe = FORMULA_START.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) || /^ | $/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const membersCsvHeader = "email,first_name,last_name,source,consent_at,added_at,status,opted_out,phone,whatsapp_consent_at";
