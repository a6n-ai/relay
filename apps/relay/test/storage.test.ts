import { env } from "cloudflare:test";
import { beforeAll, expect, it } from "vitest";
import { r2Keys } from "../src/core/r2-keys";
import { latestStorage, measureStorage, storageByWorkspace } from "../src/core/storage";
import { formatStorage } from "../src/shared/bytes";
import { cookieFor, createWorkspace } from "./console-helpers";
import { applyMigrations } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
});

const put = (key: string, size: number) => env.MAIL.put(key, new Uint8Array(size));

it("measures each workspace's own mail, leaves out webhook copies, and replaces the same day", async () => {
  const a = await createWorkspace(await cookieFor("storage-a@example.com", "user"), "storage-a");
  const b = await createWorkspace(await cookieFor("storage-b@example.com", "user"), "storage-b");
  expect(await latestStorage(env, a)).toBeNull();
  await put(r2Keys.raw(a, "2026-11-02T00:00:00Z", "one"), 1000);
  await put(r2Keys.msgHtml(a, "msg_1"), 200);
  await put(r2Keys.attachment(a, "msg_1", 0, "data.json"), 30);
  await put(r2Keys.payload(a, "msg_1"), 5000);
  await put(r2Keys.eventPayload(a, "msg_1", "message.sent"), 5000);
  await measureStorage(env, Date.UTC(2026, 10, 10));
  expect(await latestStorage(env, a)).toBe(1230);
  expect(await latestStorage(env, b)).toBe(0);

  await env.MAIL.delete(r2Keys.msgHtml(a, "msg_1"));
  await measureStorage(env, Date.UTC(2026, 10, 10, 5));
  expect(await latestStorage(env, a)).toBe(1030);

  await put(r2Keys.msgHtml(a, "msg_2"), 1000);
  await measureStorage(env, Date.UTC(2026, 10, 11));
  await put(r2Keys.msgHtml(a, "msg_3"), 70);
  await measureStorage(env, Date.UTC(2026, 11, 1));
  expect((await storageByWorkspace(env, Date.UTC(2026, 11, 2))).get(a)).toEqual({ stored: 2100, lastMonth: 1530 });
});

it("adds up more files than one listing returns", async () => {
  const workspaceId = await createWorkspace(await cookieFor("storage-pages@example.com", "user"), "storage-pages");
  for (let i = 0; i < 1005; i += 201) await Promise.all(Array.from({ length: 201 }, (_, n) => put(r2Keys.msgHtml(workspaceId, `msg_${i + n}`), 1)));
  await measureStorage(env);
  expect(await latestStorage(env, workspaceId)).toBe(1005);
});

it("writes sizes the way they are billed", () => {
  expect([null, 0, 1, 2_500_000, 1_234_000_000].map(formatStorage)).toEqual(["Not measured yet", "0 KB", "1 KB", "2.5 MB", "1.23 GB"]);
});
