import { archive, listFeed, markRead, prune, tenantOf } from "./feed";
import { flushOutbox, outboxSetup, queueEmailSql } from "./outbox";
import { resolveChannels } from "./policy";
import { checkSchema, ident, INBOX_TABLE, STATE_TABLE } from "./schema-check";
import type { AnnounceInput, Channel, EngineConfig, Fragment, NotificationEngine, NotifyInput, PlannedSend, SchemaCheckResult } from "./types";

/** A failed check is looked at again after this, so an app that has just run its migration recovers without a restart. */
const RECHECK_MS = 30_000;

function randomId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export function createEngine<TEvent extends string, TStmt>(config: EngineConfig<TEvent, TStmt>): NotificationEngine<TEvent, TStmt> {
  const { storage } = config;
  const now = config.now ?? Date.now;
  const newId = config.newId ?? (() => randomId("ntf"));
  const outbox = outboxSetup(config as EngineConfig<string>);
  const loose = config as unknown as EngineConfig<string>;

  let checked: { at: number; result: SchemaCheckResult } | null = null;
  const schema = async (): Promise<SchemaCheckResult> => {
    const t = now();
    if (checked && (checked.result.ok || t - checked.at < RECHECK_MS)) return checked.result;
    const result = await checkSchema(storage, outbox ?? undefined);
    if (!result.ok) config.onReport?.({ kind: "schema_mismatch", errors: result.errors });
    checked = { at: t, result };
    return result;
  };

  // Each table is judged on its own: a missing inbox table must not stop email, and a missing outbox must not stop the bell.
  const usable = async (): Promise<{ inApp: boolean; email: boolean }> => {
    const r = await schema();
    if (r.ok) return { inApp: true, email: true };
    const bad = (table: string) => r.errors.some((e) => e.includes(`"${table}"`));
    return { inApp: !bad(INBOX_TABLE) && !bad(STATE_TABLE), email: !outbox || !bad(outbox.table) };
  };

  function channelsFor(wanted: Channel[], extra: Pick<NotifyInput<TEvent>, "prefs" | "suppressed">, kind: "transactional" | "marketing" | undefined): Channel[] {
    return resolveChannels(wanted, extra.prefs ?? [], { kind, suppressed: extra.suppressed }).filter((c) => (c === "in_app" ? !!config.channels.in_app : !!config.channels.email));
  }

  const insertInApp = (o: { id: string; tenant: string; subject: string | null; event: string | null; title: string; body: string; link: string | null; key: string; at: number; expiresAt: number | null; guard?: Fragment; lookup?: { recipientId: string } }): Fragment => {
    const guard = o.guard ?? { sql: "1 = 1", params: [] };
    const cols = "id, tenant, subject, event, title, body, link, idempotency_key, created_at, expires_at";
    const r = config.channels.email?.recipients;
    if (o.lookup && r?.subjectColumn) {
      const [table, idCol, subjCol] = [ident(r.table), ident(r.idColumn), ident(r.subjectColumn)];
      const scope = r.tenantColumn ? ` AND r.${ident(r.tenantColumn)} = ?` : "";
      return {
        sql: `INSERT INTO inbox_notification (${cols}) SELECT ?, ?, r.${subjCol}, ?, ?, ?, ?, ?, ?, ? FROM ${table} r WHERE r.${idCol} = ?${scope} AND r.${subjCol} IS NOT NULL AND ${guard.sql} ON CONFLICT DO NOTHING`,
        params: [o.id, o.tenant, o.event, o.title, o.body, o.link, o.key, o.at, o.expiresAt, o.lookup.recipientId, ...(r.tenantColumn ? [o.tenant] : []), ...guard.params],
      };
    }
    return {
      sql: `INSERT INTO inbox_notification (${cols}) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard.sql} ON CONFLICT DO NOTHING`,
      params: [o.id, o.tenant, o.subject, o.event, o.title, o.body, o.link, o.key, o.at, o.expiresAt, ...guard.params],
    };
  };

  const finish = (statements: Fragment[], publish: { subject: string | null; tenant: string; recipientId?: string } | null, inAppIncluded: boolean, emailIncluded: boolean): PlannedSend<TStmt> => ({
    statements: statements.map((s) => storage.prepare(s.sql, s.params)),
    inAppIncluded,
    emailIncluded,
    async afterCommit() {
      if (!publish || !config.realtime) return;
      try {
        let subject = publish.subject;
        const r = config.channels.email?.recipients;
        if (!subject && publish.recipientId && r?.subjectColumn) {
          const [row] = await storage.all<{ s: string | null }>(`SELECT ${ident(r.subjectColumn)} AS s FROM ${ident(r.table)} WHERE ${ident(r.idColumn)} = ?`, [publish.recipientId]);
          subject = row?.s ?? null;
        }
        if (subject) await config.realtime.publish(subject, publish.tenant);
      } catch {
        // A lost ping must not fail the write; the bell is right on its next fetch.
      }
    },
  });

  function build(input: NotifyInput<TEvent>, ok: { inApp: boolean; email: boolean }): PlannedSend<TStmt> {
    const at = now();
    const tenant = tenantOf(input.tenant);
    const def = config.events[input.event];
    const channels = channelsFor(input.channels ?? def.channels, input, def.kind);
    const statements: Fragment[] = [];
    let inApp = false;
    let email = false;

    if (channels.includes("in_app") && ok.inApp) {
      const copy = config.channels.in_app?.render({ event: input.event, vars: input.vars, tenant });
      const lookup = !input.subject && input.emailTo ? { recipientId: input.emailTo.id } : undefined;
      if (copy && (input.subject || lookup)) {
        statements.push(insertInApp({ id: newId(), tenant, subject: input.subject ?? null, event: input.event, ...copy, link: copy.link ?? null, key: input.idempotencyKey, at, expiresAt: copy.expiresAt ?? null, guard: input.guard, lookup }));
        inApp = true;
      }
    }
    if (channels.includes("email") && ok.email && outbox && input.emailTo) {
      const q = queueEmailSql(loose, outbox, { id: randomId("rob"), now: at, tenant, event: input.event, idempotencyKey: input.idempotencyKey, payload: input.vars, to: input.emailTo, guard: input.guard });
      if (q) {
        statements.push(q);
        email = true;
      }
    }
    return finish(statements, inApp ? { subject: input.subject ?? null, tenant, recipientId: input.emailTo?.id } : null, inApp, email);
  }

  return {
    async notify(input) {
      return build(input, await usable());
    },
    plan: (input) => build(input, { inApp: true, email: true }),

    async announce(input: AnnounceInput<TEvent>) {
      const at = now();
      const tenant = tenantOf(input.tenant);
      const wanted = input.channels ?? (input.event ? config.events[input.event].channels : (["in_app"] as Channel[]));
      const channels = channelsFor(wanted, {}, input.event ? config.events[input.event].kind : undefined);
      const ok = await usable();
      const statements: Fragment[] = [];
      let inApp = false;
      let email = false;
      const rendered = input.title && input.body ? null : config.channels.in_app?.render({ event: input.event, vars: input.vars ?? {}, tenant });
      const title = input.title ?? rendered?.title;
      const body = input.body ?? rendered?.body;

      if (channels.includes("in_app") && ok.inApp && title && body !== undefined) {
        statements.push(insertInApp({ id: newId(), tenant, subject: null, event: input.event, title, body, link: input.link ?? rendered?.link ?? null, key: input.idempotencyKey, at, expiresAt: input.expiresAt ?? rendered?.expiresAt ?? null }));
        inApp = true;
      }
      if (channels.includes("email") && ok.email && outbox && input.event && input.emailRecipients) {
        for (const to of input.emailRecipients) {
          const q = queueEmailSql(loose, outbox, { id: randomId("rob"), now: at, tenant, event: input.event, idempotencyKey: `${input.idempotencyKey}:${to.id}`, payload: { ...input.vars, title, body, link: input.link ?? null }, to });
          if (q) {
            statements.push(q);
            email = true;
          }
        }
      }
      return finish(statements, null, inApp, email);
    },

    flushOutbox: async (opts) => (outbox ? flushOutbox(loose, outbox, storage, now(), opts?.limit) : { claimed: 0, sent: 0, failed: 0, nextDueAt: null }),
    prune: async (opts) => ({ deletedNotifications: await prune(storage, now(), opts) }),
    checkSchema: async () => {
      checked = null;
      return schema();
    },
    feed: (session, opts) => listFeed(storage, session, now(), opts),
    markRead: (session, ids) => markRead(storage, session, now(), ids),
    archive: (session, ids) => archive(storage, session, now(), ids),
  };
}

