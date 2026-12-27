import { SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { ART_VERSION, SITE_ORIGIN } from "../src/shared/site";
import { ORIGIN } from "./console-helpers";
import { applyMigrations } from "./migrate";

beforeAll(async () => {
  await applyMigrations();
  // The first page builds the app, which takes longer than a test may.
  await SELF.fetch(`${ORIGIN}/sign-in`);
}, 120_000);

const tag = (html: string, key: string) => [...html.matchAll(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`, "g"))].map((m) => m[1]);

describe("a shared link", () => {
  it.each([
    ["/", "og.png"],
    ["/sign-in", "og.png"],
    ["/pricing", "og-pricing.png"],
    ["/request-access", "og-access.png"],
    ["/forgot-password", "og.png"],
  ])("%s shows its picture, words and icons", async (path, image) => {
    const html = await (await SELF.fetch(`${ORIGIN}${path}`)).text();
    expect(tag(html, "og:image")).toEqual([`${SITE_ORIGIN}/landing/${image}?v=${ART_VERSION}`]);
    for (const key of ["og:type", "og:site_name", "og:description", "og:image:width", "og:image:height", "twitter:card"]) {
      expect(tag(html, key), key).toHaveLength(1);
    }
    for (const file of ["favicon.ico", "favicon.svg", "apple-touch-icon.png"]) {
      expect(html).toContain(`href="/${file}?v=${ART_VERSION}"`);
    }
  });
});
