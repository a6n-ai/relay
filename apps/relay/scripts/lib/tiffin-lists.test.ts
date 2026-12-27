import { describe, expect, it } from "vitest";
import { memberInput } from "../../src/shared/schemas";
import { chunks, findSegment, missingBlocks, phoneOf, planLists, problemWith, relayName, type SourceMember } from "./tiffin-lists.ts";

const list = (id: string) => ({ id, name: id, consent_source: "purchase", consent_at: 1_760_000_000_000, consent_note: null });
const member = (list_id: string, m: Partial<SourceMember>): SourceMember => ({ list_id, email: null, phone: null, name: null, created_at: 1, ...m });

describe("moving Tiffin Grab's lists", () => {
  it("reads Canadian numbers with or without the country code", () => {
    expect(["4165550123", "14165550123", "+14165550123", "(416) 555-0123", "+919800000000"].map(phoneOf)).toEqual([
      "+14165550123", "+14165550123", "+14165550123", "+14165550123", "+919800000000",
    ]);
    expect(["", null, "555", "0165550123", "919800000000"].map(phoneOf)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it("keeps everyone's email when a phone is shared or has changed", () => {
    const plan = planLists([list("a"), list("b")], [
      member("a", { email: "Ann@x.test ", phone: "4165550101", name: "Ann Mary Lee" }),
      member("a", { email: "bob@x.test", phone: "4165550101" }),
      member("a", { email: "cat@x.test", phone: "4165550102", created_at: 1 }),
      member("b", { email: "cat@x.test", phone: "4165550103", created_at: 2 }),
      member("b", { phone: "4165550104" }),
      member("b", { phone: "123" }),
    ]);
    const consentAt = 1_760_000_000_000;
    expect(plan.lists.map((l) => l.rows)).toEqual([
      [{ email: "ann@x.test", firstName: "Ann", lastName: "Mary Lee", consentAt }, { email: "bob@x.test", consentAt }, { email: "cat@x.test", consentAt }],
      [{ email: "cat@x.test", phone: "+14165550103", consentAt }, { phone: "+14165550104" }],
    ]);
    expect(plan).toMatchObject({ sharedPhones: 1, olderPhones: 1, badPhones: 1, unreachable: 1 });
    for (const row of plan.lists.flatMap((l) => l.rows)) expect(memberInput.safeParse(row).success).toBe(true);
  });

  it("gives lists made from customer groups and coin grants readable names", () => {
    expect(["Customer group · Nov1-Nov7th Lapsed", "Oct 17th - Oct 24th coins cga_NZT_ea9GfKTN", "27th Oct"].map(relayName)).toEqual([
      "Nov1-Nov7th Lapsed (customer group)", "Oct 17th - Oct 24th (got coins)", "27th Oct",
    ]);
  });

  it("sends only the blocks Relay lacks, and the wider one when an address has two", () => {
    const blocks = [
      { address: "A@x.test", scope: "marketing" },
      { address: "a@x.test", scope: "all" },
      { address: "b@x.test", scope: "marketing" },
      { address: "c@x.test", scope: "all" },
    ];
    expect(missingBlocks(blocks, new Set(["c@x.test"]))).toEqual([{ email: "a@x.test" }, { email: "b@x.test", stream: "marketing" }]);
  });

  it("reports rows that went missing or were refused", () => {
    expect(problemWith(5, { added: 3, existing: 1, suppressed: 1, conflicts: 0 })).toBeNull();
    expect(problemWith(5, { added: 3, existing: 1, suppressed: 0, conflicts: 0 })).toContain("counted 4");
    expect(problemWith(5, { added: 4, existing: 0, suppressed: 0, conflicts: 1 })).toContain("1 rows");
    expect(chunks([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  });
});

describe("findSegment", () => {
  it("finds a segment by its new or old name, so no list is copied into a second one", () => {
    const inRelay = new Map([["Customer group · Lapsed", "s1"], ["Paid (got coins)", "s2"], ["27th Oct", "s3"]]);
    expect(findSegment("Customer group · Lapsed", inRelay)).toEqual({ id: "s1", rename: true });
    expect(findSegment("Paid coins cga_1", inRelay)).toEqual({ id: "s2", rename: false });
    expect(findSegment("27th Oct", inRelay)).toEqual({ id: "s3", rename: false });
    expect(findSegment("27th Nov", inRelay)).toBeNull();
  });
});
