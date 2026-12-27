import { env } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { runInDurableObject } from "cloudflare:test";
import permissionMigration from "../drizzle/security/0010_segment_permission.sql?raw";
import { securityDb } from "../src/db/security/client";
import { CLIENT_MIGRATIONS, migrate } from "../src/do/migrations";
import { fromOldNames, withOldNames } from "../src/rpc/old-names";
import { applyMigrations } from "./migrate";
import { undoSegments } from "./undo-contacts";

beforeAll(applyMigrations, 120_000);

describe("lists become segments", () => {
  it("keeps every list, member, campaign and automation", async () => {
    const out = await runInDurableObject(env.CLIENT.get(env.CLIENT.idFromName("segments-rename")), (_i, { storage }) => {
      const db = storage.sql;
      migrate(storage);
      undoSegments(db);
      // Written out, so a migration added later cannot shift it.
      storage.kv.put("schema_version", 21);
      db.exec("INSERT INTO contact (id, email, tags, created_at, updated_at) VALUES ('con_1', 'ana@x.test', '[]', 1, 1)");
      db.exec("INSERT INTO contact_list (id, app_id, name, consent_source, import_ref, created_at, updated_at) VALUES ('ctl_a', 'app_1', 'VIPs', 'express_optin', 'tg:1', 1, 1)");
      db.exec("INSERT INTO contact_list_member (id, list_id, app_id, contact_id, source, consent_at, created_at) VALUES ('clm_1', 'ctl_a', 'app_1', 'con_1', 'import', 5, 6)");
      db.exec(`INSERT INTO campaign (id, app_id, name, list_ids, created_at, updated_at) VALUES ('cmp_a', 'app_1', 'Weekend', '["ctl_a"]', 1, 1)`);
      db.exec("INSERT INTO campaign (id, app_id, name, audience_kind, created_at, updated_at) VALUES ('cmp_h', 'app_1', 'Rule', 'hook', 1, 1)");
      db.exec("INSERT INTO automation (id, app_id, name, list_id, template_id, from_email, delay_hours, enabled, created_at, updated_at) VALUES ('atm_1', 'app_1', 'Hi', 'ctl_a', 'tpl_1', 'a@x.test', 0, 1, 1, 1)");
      const version = migrate(storage);
      return {
        version,
        segments: db.exec("SELECT id, name, import_ref FROM segment").toArray(),
        members: db.exec("SELECT id, segment_id, contact_id, consent_at, created_at FROM segment_member").toArray(),
        campaigns: db.exec("SELECT id, segment_ids, audience_kind FROM campaign ORDER BY id").toArray(),
        automations: db.exec("SELECT id, segment_id FROM automation").toArray(),
        old: db.exec("SELECT name FROM sqlite_master WHERE name LIKE 'contact_list%' OR name = 'automation_list'").toArray(),
      };
    });
    expect(out).toEqual({
      version: CLIENT_MIGRATIONS.length,
      segments: [{ id: "ctl_a", name: "VIPs", import_ref: "tg:1" }],
      members: [{ id: "clm_1", segment_id: "ctl_a", contact_id: "con_1", consent_at: 5, created_at: 6 }],
      campaigns: [
        { id: "cmp_a", segment_ids: '["ctl_a"]', audience_kind: "segments" },
        { id: "cmp_h", segment_ids: "[]", audience_kind: "hook" },
      ],
      automations: [{ id: "atm_1", segment_id: "ctl_a" }],
      old: [],
    });
  });

  it("carries the permission of saved keys over, and leaves the others alone", async () => {
    const db = securityDb(env);
    await db.run(sql`CREATE TABLE permission_check (permissions TEXT)`);
    await db.run(sql`INSERT INTO permission_check VALUES ('{"list":["read","write"],"log":["read"]}'), ('{"log":["read"]}'), (NULL)`);
    const statement = permissionMigration.split("--> statement-breakpoint").find((s) => s.includes("`apikey`"))!;
    await db.run(sql.raw(statement.replace("`apikey`", "permission_check")));
    const rows = await db.all<{ permissions: string | null }>(sql`SELECT permissions FROM permission_check`);
    await db.run(sql`DROP TABLE permission_check`);
    expect(rows.map((r) => r.permissions)).toEqual(['{"segment":["read","write"],"log":["read"]}', '{"log":["read"]}', null]);
  });
});

describe("old names on the binding", () => {
  it("answers with both names and takes either", () => {
    expect(withOldNames({ id: "cmp_1", segmentIds: ["ctl_a"] })).toEqual({ id: "cmp_1", segmentIds: ["ctl_a"], listIds: ["ctl_a"] });
    expect(fromOldNames({ name: "A", audienceKind: "lists", listIds: ["ctl_a"] })).toEqual({ name: "A", audienceKind: "segments", segmentIds: ["ctl_a"] });
    expect(fromOldNames({ audienceKind: "hook", segmentIds: [] })).toEqual({ audienceKind: "hook", segmentIds: [] });
    expect(fromOldNames(null)).toBeNull();
  });
});
