// One-off: copies Tiffin Grab's contact lists from its own D1 into Relay's Audience. Delete this file and lib/tiffin-lists.ts once it has run.
// Prints counts only, writes no file, and never changes Tiffin Grab's database. Without --apply it changes nothing in Relay either.
//   RELAY_URL=https://relay.a6n.ai RELAY_API_KEY=<Tiffin Grab app key> node scripts/move-tiffin-lists.ts [--apply]
import { spawnSync } from "node:child_process";
import { APP_DIR } from "./lib/run.ts";
import { chunks, findSegment, missingBlocks, planLists, problemWith, relayName, type SourceBlock, type SourceList, type SourceMember, type Totals } from "./lib/tiffin-lists.ts";

const DATABASE = "tiffin-grab-prod";
const IMPORT_MAX = 1000;
// Relay allows 600 calls a minute for a key. Tiffin Grab's own mail shares that, so stay well under it.
const PAUSE_MS = 250;

// Two test lists.
const SKIP = new Set(["ctl_-TeGcRD2xCb9", "ctl_l8SOQUhFfT6a"]);

const apply = process.argv.includes("--apply");
const base = process.env.RELAY_URL?.replace(/\/$/, "");
const key = process.env.RELAY_API_KEY;
if (!base || !key) throw new Error("set RELAY_URL and RELAY_API_KEY");

function read<T>(sql: string): T[] {
  const res = spawnSync("pnpm", ["exec", "wrangler", "d1", "execute", DATABASE, "--remote", "--json", "--command", sql], {
    cwd: APP_DIR,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  // The output can hold customers, so a failure names the step and nothing else.
  if (res.status !== 0) throw new Error(`could not read ${DATABASE}`);
  return (JSON.parse(res.stdout) as { results: T[] }[])[0].results;
}

async function relay<T>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
  await new Promise((done) => setTimeout(done, PAUSE_MS));
  const res = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path.split("?")[0]} answered ${res.status}`);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const lists = read<SourceList>("SELECT id, name, consent_source, consent_at, consent_note FROM contact_list ORDER BY created_at, id")
  .filter((l) => !SKIP.has(l.id));
const members = lists.flatMap((l) =>
  read<SourceMember>(`SELECT list_id, email, phone, name, created_at FROM contact_list_member WHERE list_id = '${l.id.replaceAll("'", "''")}' ORDER BY created_at, id`),
);
const blocks = read<SourceBlock>("SELECT address, scope FROM message_suppression WHERE channel = 'email'");
const plan = planLists(lists, members);

const held = new Set<string>();
// Live Relay refuses its own cursor for this list, so narrow the prefix until each answer fits on one page.
async function readHeld(emails: string[], length: number): Promise<void> {
  for (const prefix of new Set(emails.map((e) => e.slice(0, length)))) {
    const page = await relay<{ data: { email: string }[]; nextCursor: string | null }>("GET", `/suppressions?prefix=${encodeURIComponent(prefix)}`);
    for (const row of page.data) held.add(row.email);
    const longer = emails.filter((e) => e.startsWith(prefix) && e.length > length);
    if (page.nextCursor && longer.length) await readHeld(longer, length + 1);
  }
}
await readHeld(blocks.map((b) => b.address.trim().toLowerCase()), 1);
const missing = missingBlocks(blocks, held);
const inRelay = new Map((await relay<{ data: { id: string; name: string }[] }>("GET", "/segments")).data.map((l) => [l.name, l.id]));

console.log(`Tiffin Grab: ${lists.length} lists to copy (${SKIP.size} left out), ${members.length} members, ${blocks.length} blocks`);
console.log(`Phones left out: ${plan.sharedPhones} shared by several emails, ${plan.olderPhones} older, ${plan.badPhones} unreadable`);
console.log(`Members with no way to reach them: ${plan.unreachable}`);
console.log(`Blocks Relay does not have yet: ${missing.length}`);

if (apply) for (const block of missing) await relay("POST", "/suppressions", block);

const problems: string[] = [];
for (const { list, rows } of plan.lists) {
  const name = relayName(list.name);
  const match = findSegment(list.name, inRelay);
  let id = match?.id;
  if (!apply) {
    console.log(`${name}: would send ${rows.length} to ${match ? `the segment Relay has${match.rename ? `, renamed from "${list.name}"` : ""}` : "a new segment"}`);
    continue;
  }
  if (match?.rename) await relay("PATCH", `/segments/${match.id}`, { name });
  id ??= (
    await relay<{ data: { id: string } }>("POST", "/segments", {
      name,
      consentSource: list.consent_source,
      consentNote: list.consent_note ?? undefined,
    })
  ).data.id;
  const total: Totals = { added: 0, existing: 0, suppressed: 0, conflicts: 0 };
  for (const part of chunks(rows, IMPORT_MAX)) {
    const { data } = await relay<{ data: Totals }>("POST", `/segments/${id}/import`, { rows: part });
    for (const k of Object.keys(total) as (keyof Totals)[]) total[k] += data[k];
  }
  const problem = problemWith(rows.length, total);
  if (problem) problems.push(`${name}: ${problem}`);
  console.log(`${name}: ${total.added} added, ${total.existing} already there, ${total.suppressed} blocked, ${total.conflicts} refused`);
}
if (!apply) console.log("Dry run: nothing changed. Add --apply to copy.");
if (problems.length) throw new Error(`Check these lists:\n${problems.join("\n")}`);
