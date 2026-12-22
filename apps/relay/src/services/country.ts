import { getWorkspaceProfile, updateWorkspaceProfile } from "../core/workspace-profile";
import type { Env } from "../env";
import { RelayError } from "../shared/errors";
import { isCountry, profileFor, type CountryProfile } from "../shared/countries";
import { refreshWorkspaceLimits } from "./limits";
import { audit, type Principal } from "./principal";

export async function getCountry(env: Env, p: Principal): Promise<CountryProfile> {
  return profileFor((await getWorkspaceProfile(env, p.workspaceId)).mailingCountry);
}

// The country decides the marketing rules, retention default, tax and currency, so a change is audited with the value it replaced.
export async function setMailingCountry(env: Env, p: Principal, code: string): Promise<CountryProfile> {
  if (!isCountry(code)) throw new RelayError("invalid input");
  const before = (await getWorkspaceProfile(env, p.workspaceId)).mailingCountry;
  if (before !== code) {
    await updateWorkspaceProfile(env, p.workspaceId, { mailingCountry: code });
    await refreshWorkspaceLimits(env, p.workspaceId);
    await audit(env, p, "workspace.country", p.workspaceId, { from: before, to: code });
  }
  return profileFor(code);
}
