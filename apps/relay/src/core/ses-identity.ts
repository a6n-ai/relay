import { AwsError, encodePathSegment } from "@foundry/cloud";
import type { Env } from "../env";
import { sesClient } from "./ses";

export type SesIdentity = {
  verified: boolean;
  dkimStatus: "PENDING" | "SUCCESS" | "FAILED" | "TEMPORARY_FAILURE" | "NOT_STARTED";
  dkimTokens: string[];
  /** The domain's own bounce domain, or null while bounces use Amazon's. */
  mailFrom: { domain: string; status: "PENDING" | "SUCCESS" | "FAILED" | "TEMPORARY_FAILURE"; rejectsWithoutMx: boolean } | null;
};

type SesIdentityApi = {
  create(region: string, domain: string): Promise<{ alreadyExists: boolean }>;
  get(region: string, domain: string): Promise<SesIdentity | null>;
  /** Mail keeps going out with Amazon's bounce domain whenever ours cannot be read. */
  setMailFrom(region: string, domain: string, mailFrom: string): Promise<void>;
  delete(region: string, domain: string): Promise<void>;
};

type SesIdentityResponse = {
  VerifiedForSendingStatus?: boolean;
  DkimAttributes?: { Status?: SesIdentity["dkimStatus"]; Tokens?: string[] };
  MailFromAttributes?: {
    MailFromDomain?: string;
    MailFromDomainStatus?: NonNullable<SesIdentity["mailFrom"]>["status"];
    BehaviorOnMxFailure?: "USE_DEFAULT_VALUE" | "REJECT_MESSAGE";
  };
};

const CALL = { retries: 0, timeoutMs: 10_000 };

export function sesIdentityApi(env: Env, fetchImpl?: typeof fetch): SesIdentityApi {
  if (env.SES_TRANSPORT === "memory") return memorySesIdentity;
  const base = (region: string) => `https://email.${region}.amazonaws.com/v2/email/identities`;
  return {
    async create(region, domain) {
      try {
        await sesClient(region, env, fetchImpl).json(base(region), { json: { EmailIdentity: domain }, ...CALL });
        return { alreadyExists: false };
      } catch (err) {
        if (err instanceof AwsError && err.code === "AlreadyExistsException") return { alreadyExists: true };
        throw err;
      }
    },
    async get(region, domain) {
      try {
        const res = await sesClient(region, env, fetchImpl).json<SesIdentityResponse>(
          `${base(region)}/${encodePathSegment(domain)}`,
          CALL,
        );
        const from = res.MailFromAttributes;
        return {
          verified: res.VerifiedForSendingStatus === true,
          dkimStatus: res.DkimAttributes?.Status ?? "NOT_STARTED",
          dkimTokens: res.DkimAttributes?.Tokens ?? [],
          mailFrom: from?.MailFromDomain
            ? { domain: from.MailFromDomain, status: from.MailFromDomainStatus ?? "PENDING", rejectsWithoutMx: from.BehaviorOnMxFailure === "REJECT_MESSAGE" }
            : null,
        };
      } catch (err) {
        if (err instanceof AwsError && err.status === 404) return null;
        throw err;
      }
    },
    async setMailFrom(region, domain, mailFrom) {
      await sesClient(region, env, fetchImpl).json(`${base(region)}/${encodePathSegment(domain)}/mail-from`, {
        method: "PUT",
        json: { MailFromDomain: mailFrom, BehaviorOnMxFailure: "USE_DEFAULT_VALUE" },
        ...CALL,
      });
    },
    async delete(region, domain) {
      try {
        await sesClient(region, env, fetchImpl).json(`${base(region)}/${encodePathSegment(domain)}`, { method: "DELETE", ...CALL });
      } catch (err) {
        if (!(err instanceof AwsError && err.status === 404)) throw err;
      }
    },
  };
}

const memoryIdentities = new Map<string, SesIdentity>();
const memoryKey = (region: string, domain: string) => `${region}/${domain}`;

// Tests preset an identity to stand in for one already in the shared SES account or verified by DNS.
export const memorySesIdentity: SesIdentityApi & { preset(region: string, domain: string, identity: Omit<SesIdentity, "mailFrom"> & Partial<SesIdentity>): void } = {
  async create(region, domain) {
    if (memoryIdentities.has(memoryKey(region, domain))) return { alreadyExists: true };
    memoryIdentities.set(memoryKey(region, domain), { verified: false, dkimStatus: "PENDING", dkimTokens: ["tok1", "tok2", "tok3"], mailFrom: null });
    return { alreadyExists: false };
  },
  async get(region, domain) {
    return memoryIdentities.get(memoryKey(region, domain)) ?? null;
  },
  async setMailFrom(region, domain, mailFrom) {
    const identity = memoryIdentities.get(memoryKey(region, domain));
    if (identity) memoryIdentities.set(memoryKey(region, domain), { ...identity, mailFrom: { domain: mailFrom, status: "PENDING", rejectsWithoutMx: false } });
  },
  async delete(region, domain) {
    memoryIdentities.delete(memoryKey(region, domain));
  },
  preset(region, domain, identity) {
    memoryIdentities.set(memoryKey(region, domain), { mailFrom: null, ...identity });
  },
};
