import { describe, expect, it } from "vitest";
import type { ZodType } from "zod";
import { campaignCreateInput, campaignPatch, segmentInput, membersImportInput, membersReplaceInput, segmentPatch, sessionCreateInput, templateInput, templatePatch } from "../src/services/schemas";
import { automationInput, automationPatch } from "../src/console/schemas";
import { accessRequestInput } from "../src/services/access-requests";
import { addBody } from "../src/routes/api/v1/suppressions";
import { hookInputSchema } from "../src/core/audience-hook";
import { memberInput } from "../src/shared/schemas";
import { sendBody, templateSendSchema } from "../src/shared/schemas";
import { webhookInputSchema, webhookPatchSchema } from "../src/core/webhooks";
import { whatsappSendSchema } from "../src/services/whatsapp-messages";
import { scheduleBody } from "../src/routes/api/v1/campaigns.$id.$action";

type Endpoint = { route: string; title: string; method: string; path: string; schema?: string; body?: unknown };

// A fixture's `schema` names an entry here; the entry fixes the route file that parses with that exact export.
const SCHEMAS: Record<string, { route: string; schema: ZodType }> = {
  send: { route: "messages.ts", schema: sendBody },
  sendTemplate: { route: "templates.send.ts", schema: templateSendSchema },
  templateCreate: { route: "templates.ts", schema: templateInput },
  templatePatch: { route: "templates.$id.ts", schema: templatePatch },
  segmentCreate: { route: "segments.ts", schema: segmentInput },
  segmentPatch: { route: "segments.$id.ts", schema: segmentPatch },
  member: { route: "segments.$id.members.ts", schema: memberInput },
  membersReplace: { route: "segments.$id.members.ts", schema: membersReplaceInput },
  membersImport: { route: "segments.$id.import.ts", schema: membersImportInput },
  campaignCreate: { route: "campaigns.ts", schema: campaignCreateInput },
  campaignPatch: { route: "campaigns.$id.ts", schema: campaignPatch },
  campaignSchedule: { route: "campaigns.$id.$action.ts", schema: scheduleBody },
  webhookCreate: { route: "webhooks.ts", schema: webhookInputSchema },
  webhookPatch: { route: "webhooks.$id.ts", schema: webhookPatchSchema },
  sessionCreate: { route: "sessions.ts", schema: sessionCreateInput },
  suppressionAdd: { route: "suppressions.ts", schema: addBody },
  automationCreate: { route: "automations.ts", schema: automationInput },
  automationPatch: { route: "automations.$id.ts", schema: automationPatch },
  audienceHook: { route: "audience-hook.ts", schema: hookInputSchema },
  accessRequest: { route: "access-requests.ts", schema: accessRequestInput },
  whatsappSend: { route: "whatsapp.messages.ts", schema: whatsappSendSchema },
};

const files = import.meta.glob<Endpoint[]>("../../relay-docs/src/fixtures/*.json", { eager: true, import: "default" });
const endpoints = Object.entries(files).flatMap(([file, list]) => list.map((e) => ({ file, ...e })));
const pages = Object.values(import.meta.glob<string>("../../relay-docs/src/content/docs/docs/api/*.mdx", { eager: true, query: "?raw", import: "default" })).join("\n");
// Drops <!-- --> and {/* */} comments by scanning; an unclosed one drops the rest, so no opener survives.
const stripComments = (s: string): string => {
  let out = "";
  for (let i = 0; i < s.length; ) {
    const html = s.indexOf("<!--", i);
    const jsx = s.indexOf("{/*", i);
    const at = html < 0 ? jsx : jsx < 0 ? html : Math.min(html, jsx);
    if (at < 0) return out + s.slice(i);
    out += s.slice(i, at);
    const close = at === html ? s.indexOf("-->", at + 4) : s.indexOf("*/}", at + 3);
    if (close < 0) return out;
    i = close + 3;
  }
  return out;
};
const rendered = new Set(
  [...stripComments(pages).matchAll(/<Endpoint file="([^"]+)" title=("(?:[^"\\]|\\.)*") \/>/g)].map((m) => `${m[1]}|${JSON.parse(m[2])}`),
);
const routeFiles = Object.keys(import.meta.glob("../src/routes/api/v1/*.ts")).map((p) => p.split("/").pop()!);

describe("docs fixtures", () => {
  it("finds fixtures and route files", () => {
    expect(endpoints.length).toBeGreaterThan(0);
    expect(routeFiles.length).toBeGreaterThan(0);
  });

  it.each(endpoints.map((e) => [`${e.method} ${e.path} (${e.title})`, e] as const))("%s parses against its route schema", (_name, e) => {
    if (!e.schema) {
      expect(e.body, "a fixture with a body names its schema").toBeUndefined();
      return;
    }
    const entry = SCHEMAS[e.schema];
    expect(entry, `unknown schema ${e.schema}`).toBeDefined();
    expect(e.route, `schema ${e.schema} belongs to ${entry.route}`).toBe(entry.route);
    const result = entry.schema.safeParse(e.body);
    expect(result.success, result.success ? "" : JSON.stringify(result.error.issues)).toBe(true);
  });

  it.each(routeFiles)("route file %s has a fixture", (route) => {
    expect(endpoints.some((e) => e.route === route)).toBe(true);
  });

  it("names only route files that exist", () => {
    expect(endpoints.filter((e) => !routeFiles.includes(e.route)).map((e) => e.route)).toEqual([]);
  });

  it("has no two fixtures with the same title in one file", () => {
    const keys = endpoints.map((e) => `${e.file}|${e.title}`);
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
  });

  it.each(endpoints.map((e) => [e.title, e] as const))("%s is rendered on an API page", (_name, e) => {
    expect(rendered.has(`${e.file.split("/").pop()!.replace(".json", "")}|${e.title}`)).toBe(true);
  });

  it("never mentions an internal secret name", () => {
    expect(JSON.stringify(endpoints)).not.toMatch(/_SECRET/);
  });
});
