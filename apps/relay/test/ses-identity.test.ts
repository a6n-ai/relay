import { describe, expect, it, vi } from "vitest";
import { sesIdentityApi } from "../src/core/ses-identity";
import type { Env } from "../src/env";

const credsEnv = { AWS_ACCESS_KEY_ID: "AKIDTEST", AWS_SECRET_ACCESS_KEY: "secret" } as Partial<Env> as Env;
const json = (status: number, body: unknown) =>
  vi.fn(async (_req: Request) => new Response(JSON.stringify(body), { status }));

describe("sesIdentityApi over SES v2", () => {
  it("creates an identity with a POST and reports an existing one as alreadyExists", async () => {
    const created = json(200, {});
    await expect(sesIdentityApi(credsEnv, created as unknown as typeof fetch).create("us-east-1", "new.test")).resolves.toEqual({
      alreadyExists: false,
    });
    const req = created.mock.calls[0][0];
    expect(req.method).toBe("POST");
    expect(req.url).toBe("https://email.us-east-1.amazonaws.com/v2/email/identities");
    expect(await req.clone().json()).toEqual({ EmailIdentity: "new.test" });

    const exists = json(400, { __type: "AlreadyExistsException", message: "exists" });
    await expect(sesIdentityApi(credsEnv, exists as unknown as typeof fetch).create("us-east-1", "new.test")).resolves.toEqual({
      alreadyExists: true,
    });
  });

  it("maps a GET to the identity's verification and DKIM state, and a 404 to null", async () => {
    const found = json(200, {
      VerifiedForSendingStatus: true,
      DkimAttributes: { Status: "SUCCESS", Tokens: ["t1", "t2", "t3"] },
      MailFromAttributes: { MailFromDomain: "mail.seen.test", MailFromDomainStatus: "SUCCESS", BehaviorOnMxFailure: "REJECT_MESSAGE" },
    });
    await expect(sesIdentityApi(credsEnv, found as unknown as typeof fetch).get("ap-south-1", "seen.test")).resolves.toEqual({
      verified: true,
      dkimStatus: "SUCCESS",
      dkimTokens: ["t1", "t2", "t3"],
      mailFrom: { domain: "mail.seen.test", status: "SUCCESS", rejectsWithoutMx: true },
    });
    const req = found.mock.calls[0][0];
    expect(req.method).toBe("GET");
    expect(req.url).toBe("https://email.ap-south-1.amazonaws.com/v2/email/identities/seen.test");

    const missing = json(404, { __type: "NotFoundException", message: "nope" });
    await expect(sesIdentityApi(credsEnv, missing as unknown as typeof fetch).get("ap-south-1", "gone.test")).resolves.toBeNull();
  });

  it("sets a bounce domain that never stops mail", async () => {
    const ok = json(200, {});
    await sesIdentityApi(credsEnv, ok as unknown as typeof fetch).setMailFrom("ap-south-1", "a.test", "send.a.test");
    const req = ok.mock.calls[0][0];
    expect(req.method).toBe("PUT");
    expect(req.url).toBe("https://email.ap-south-1.amazonaws.com/v2/email/identities/a.test/mail-from");
    expect(await req.clone().json()).toEqual({ MailFromDomain: "send.a.test", BehaviorOnMxFailure: "USE_DEFAULT_VALUE" });
  });

  it("treats a 404 on delete as success and surfaces a 500", async () => {
    const gone = json(404, { __type: "NotFoundException", message: "nope" });
    await expect(sesIdentityApi(credsEnv, gone as unknown as typeof fetch).delete("ap-south-1", "gone.test")).resolves.toBeUndefined();
    expect(gone.mock.calls[0][0].method).toBe("DELETE");
    const down = json(500, { __type: "InternalFailure", message: "down" });
    await expect(sesIdentityApi(credsEnv, down as unknown as typeof fetch).delete("ap-south-1", "down.test")).rejects.toThrow();
  });
});
