import { describe, expect, it, vi } from "vitest";
import { sesTenantApi } from "../src/core/ses-tenants";
import type { Env } from "../src/env";

const credsEnv = { AWS_ACCESS_KEY_ID: "AKIDTEST", AWS_SECRET_ACCESS_KEY: "secret" } as Partial<Env> as Env;

describe("sesTenantApi over SES v2", () => {
  it("links the domains and every configuration set of the region, and is safe to repeat", async () => {
    const calls: [string, unknown][] = [];
    const ses = vi.fn(async (req: Request) => {
      const path = new URL(req.url).pathname;
      calls.push([path, await req.clone().json()]);
      if (path.endsWith("/get")) return new Response(JSON.stringify({ Tenant: { TenantArn: "arn:aws:ses:ap-south-1:123:tenant/relay-a/tn-1" } }));
      return new Response(JSON.stringify({ __type: "AlreadyExistsException", message: "exists" }), { status: 400 });
    });
    const api = sesTenantApi(credsEnv, ses as unknown as typeof fetch);
    await api.create("ap-south-1", "relay-a");
    await api.link("ap-south-1", "relay-a", ["a.test"]);
    const link = (resource: string) => ["/v2/email/tenants/resources", { TenantName: "relay-a", ResourceArn: `arn:aws:ses:ap-south-1:123:${resource}` }];
    expect(calls).toEqual([
      ["/v2/email/tenants", { TenantName: "relay-a" }],
      ["/v2/email/tenants/get", { TenantName: "relay-a" }],
      link("identity/a.test"),
      link("configuration-set/relay-prod"),
      link("configuration-set/relay-prod-tracked"),
      link("configuration-set/relay-marketing"),
    ]);
  });

  it("surfaces a refusal", async () => {
    const denied = async () => new Response(JSON.stringify({ __type: "AccessDeniedException", message: "no" }), { status: 403 });
    await expect(sesTenantApi(credsEnv, denied as unknown as typeof fetch).create("ap-south-1", "relay-a")).rejects.toThrow();
  });
});
