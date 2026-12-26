import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { requireActor } from "../src/console/actor";
import { uploadImage } from "../src/services/images";
import { IMAGE_MAX_BYTES } from "../src/shared/limits";
import { cookieFor, createWorkspace, headersFor, ORIGIN, setActive } from "./console-helpers";
import { applyMigrations } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
  await SELF.fetch(`${ORIGIN}/sign-in`);
}, 120_000);

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const file = (bytes: number[] | Uint8Array, type = "image/png") => new File([new Uint8Array(bytes)], "a.png", { type });

describe("email images", () => {
  it("stores an image and serves it publicly, and refuses anything else", async () => {
    const cookie = await cookieFor("img@example.com", "user");
    await setActive(cookie, await createWorkspace(cookie, "img-co"));
    const owner = await requireActor(env, headersFor(cookie));

    const { url } = await uploadImage(env, owner, file([...PNG, 1, 2]));
    expect(new URL(url).pathname).toMatch(/^\/i\/[0-9a-f]{32}\.png$/);
    const res = await SELF.fetch(url);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([...PNG, 1, 2]));

    // The bytes decide, not the name or the claimed type.
    await expect(uploadImage(env, owner, file([...new TextEncoder().encode("<svg onload=alert(1)>")]))).rejects.toThrow("not an image");
    await expect(uploadImage(env, owner, file(new Uint8Array(IMAGE_MAX_BYTES + 1)))).rejects.toThrow("image too large");
  });

  it("answers 404 for an unknown or malformed name", async () => {
    for (const name of ["0".repeat(32) + ".png", "nope", "..%2Fsecret"]) {
      const res = await SELF.fetch(`${ORIGIN}/i/${name}`);
      expect(res.status).toBe(404);
      await res.body?.cancel();
    }
  });
});
