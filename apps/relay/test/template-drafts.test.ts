import { defaultTheme } from "@foundry/editor/theme";
import { env, runInDurableObject } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import {
  getVersionRow,
  listVersionRows,
  publishDraftRow,
  saveDraftRow,
  saveVersionRow,
  templateEditState,
  type EmailDraft,
} from "../src/do/template-drafts";
import { createTemplateRow, deleteTemplateRow, getTemplateRow, updateTemplateRow } from "../src/do/templates";
import { applyMigrations } from "./migrate";

beforeAll(applyMigrations, 120_000);

const FOOTER = '<a href="{{unsubscribe_url}}">Stop</a> {{postal_address}}';
const GOOD = { html: `<p>New</p>${FOOTER}`, text: "New {{unsubscribe_url}} {{postal_address}}" };
const draft = (subject: string): EmailDraft => ({ subject, previewText: "", content: { v: 1, surface: "email", mode: "code", source: subject, theme: defaultTheme } });

let n = 0;
/** A template that is live with HTML written before the editor. */
function withTemplate(run: (sql: SqlStorage, id: string) => void): Promise<void> {
  const name = `drafts-${n++}`;
  const stub = env.CLIENT.get(env.CLIENT.idFromName(name));
  return stub.ping(name).then(() =>
    runInDurableObject(stub, (_instance, state) => {
      const sql = state.storage.sql;
      run(sql, createTemplateRow(sql, "app_1", { name: "Menu", subject: "Old", html: `<p>Old</p>${FOOTER}`, text: "Old {{unsubscribe_url}} {{postal_address}}" }).id);
    }),
  );
}
const automation = (sql: SqlStorage, id: string, templateId: string, enabled = 1, from = "hi@example.com") =>
  sql.exec(
    "INSERT INTO automation (id, app_id, name, segment_id, template_id, from_email, delay_hours, enabled, created_at, updated_at) VALUES (?, 'app_1', ?, 'lst_1', ?, ?, 0, ?, 1, 1)",
    id,
    `Auto ${id}`,
    templateId,
    from,
    enabled,
  );
const publish = (sql: SqlStorage, id: string, rev: number, confirmed: string[] = [], rendered = GOOD) =>
  publishDraftRow(sql, id, { rev, rendered, confirmed, by: "usr_1" }, "1 Main St");

describe("template drafts", () => {
  it("keeps the live email unchanged while a draft is edited", () =>
    withTemplate((sql, id) => {
      expect(templateEditState(sql, id)).toMatchObject({ rev: 0, published: null, draft: null, publishedAt: expect.any(Number) });
      expect(saveDraftRow(sql, id, 0, draft("New"))).toEqual({ rev: 1 });
      expect(getTemplateRow(sql, id)).toMatchObject({ subject: "Old" });
      expect(templateEditState(sql, id).draft).toEqual(draft("New"));
    }));

  it("refuses a save or a publish from an older copy", () =>
    withTemplate((sql, id) => {
      saveDraftRow(sql, id, 0, draft("Mine"));
      expect(() => saveDraftRow(sql, id, 0, draft("Theirs"))).toThrow("template changed");
      expect(() => publish(sql, id, 0)).toThrow("template changed");
      expect(templateEditState(sql, id).draft).toEqual(draft("Mine"));
    }));

  it("publishes the draft and keeps the HTML that was live before the editor", () =>
    withTemplate((sql, id) => {
      saveDraftRow(sql, id, 0, draft("New"));
      expect(publish(sql, id, 1)).toEqual({ status: "published", rev: 2 });
      expect(getTemplateRow(sql, id)).toMatchObject({ subject: "New", ...GOOD });
      expect(templateEditState(sql, id)).toMatchObject({ rev: 2, published: draft("New"), draft: null });
      const versions = listVersionRows(sql, id);
      expect(versions.map((v) => [v.reason, v.subject, v.live])).toEqual([["published", "New", true], ["replaced", "Old", false]]);
      expect(getVersionRow(sql, id, versions[1]!.id)).toMatchObject({ value: null, html: `<p>Old</p>${FOOTER}` });
      expect(() => publish(sql, id, 2)).toThrow("nothing to publish");
    }));

  it("names the enabled automations and publishes only once each is confirmed", () =>
    withTemplate((sql, id) => {
      automation(sql, "aut_a", id);
      automation(sql, "aut_off", id, 0);
      saveDraftRow(sql, id, 0, draft("New"));
      const ask = { status: "confirm", automations: [{ id: "aut_a", name: "Auto aut_a" }] };
      expect(publish(sql, id, 1)).toEqual(ask);
      expect(getTemplateRow(sql, id)!.subject).toBe("Old");
      automation(sql, "aut_b", id);
      expect(publish(sql, id, 1, ["aut_a"])).toMatchObject({ status: "confirm", automations: [{ id: "aut_a" }, { id: "aut_b" }] });
      expect(publish(sql, id, 1, ["aut_a", "aut_b"])).toMatchObject({ status: "published" });
    }));

  it("refuses a version that would stop an automation, but not for a problem it already had", () =>
    withTemplate((sql, id) => {
      automation(sql, "aut_a", id, 1, "");
      saveDraftRow(sql, id, 0, draft("New"));
      expect(publish(sql, id, 1, ["aut_a"], { html: "<p>No footer</p>", text: "No footer" })).toEqual({
        status: "not_ready",
        automations: [{ id: "aut_a", name: "Auto aut_a", problems: expect.arrayContaining(["unsubscribe_missing"]) }],
      });
      expect(getTemplateRow(sql, id)!.subject).toBe("Old");
      expect(publish(sql, id, 1, ["aut_a"])).toMatchObject({ status: "published" });
    }));

  it("keeps the newest 50 versions and always the live one", () =>
    withTemplate((sql, id) => {
      saveDraftRow(sql, id, 0, draft("Live"));
      publish(sql, id, 1);
      saveDraftRow(sql, id, 2, draft("Next"));
      for (let i = 0; i < 55; i++) saveVersionRow(sql, id, "session", "usr_1");
      const versions = listVersionRows(sql, id);
      expect(versions).toHaveLength(51);
      expect(versions.filter((v) => v.live).map((v) => v.subject)).toEqual(["Live"]);
      expect(versions[0]).toMatchObject({ reason: "session", subject: "Next" });
    }));

  it("lets the API replace the email at once, and keeps the draft it replaced", () =>
    withTemplate((sql, id) => {
      saveDraftRow(sql, id, 0, draft("Unpublished work"));
      updateTemplateRow(sql, id, { name: "Renamed" });
      expect(templateEditState(sql, id)).toMatchObject({ rev: 1, draft: draft("Unpublished work") });
      updateTemplateRow(sql, id, { html: "<p>API</p>" });
      expect(templateEditState(sql, id)).toMatchObject({ rev: 2, draft: null, published: null });
      expect(getTemplateRow(sql, id)).toMatchObject({ subject: "Old", html: "<p>API</p>" });
      const versions = listVersionRows(sql, id);
      expect(versions.map((v) => v.subject)).toEqual(["Unpublished work", "Old"]);
      expect(versions.every((v) => !v.live)).toBe(true);
    }));

  it("deletes a template's versions with it", () =>
    withTemplate((sql, id) => {
      saveVersionRow(sql, id, "session", "usr_1");
      deleteTemplateRow(sql, id);
      expect(sql.exec("SELECT id FROM template_version").toArray()).toEqual([]);
    }));
});
