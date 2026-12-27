import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { runAdmin } from "./guard";
import { decideAccessRequest, listAccessRequests } from "../services/access-requests";
import {
  joinWorkspace,
  listDeadLetters,
  listWorkspaces,
  rebuildMailList,
  setAudienceBinding,
  setHealthOverride,
  setSendingPaused,
  setWorkspaceInviteCap,
  setWorkspacePersonalRead,
  setWorkspaceDailyQuota,
  setWorkspaceQuota,
  setWorkspaceRegion,
  setWorkspaceStatus,
  setSeparateReputation,
  workspaceHealth,
} from "../services/admin";
import { AUDIENCE_BINDINGS } from "../shared/audience";
import { MAX_INVITES_PER_DAY, MAX_MONTHLY_QUOTA, WORKSPACE_STATUSES } from "../shared/limits";
import { validate } from "./schemas";

export const fetchWorkspaces = createServerFn({ method: "GET" }).handler(() => runAdmin(() => listWorkspaces(env), { write: false }));

export const fetchDeadLetters = createServerFn({ method: "GET" }).handler(() => runAdmin(() => listDeadLetters(env), { write: false }));

export const setWorkspaceStatusFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ workspaceId: z.string().min(1), status: z.enum(WORKSPACE_STATUSES) })))
  .handler(({ data }) => runAdmin((admin) => setWorkspaceStatus(env, admin, data.workspaceId, data.status)));

export const joinWorkspaceFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ workspaceId: z.string().min(1) })))
  .handler(({ data }) => runAdmin((admin) => joinWorkspace(env, admin, data.workspaceId)));

export const setWorkspaceRegionFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ workspaceId: z.string().min(1), region: z.string().min(1).max(40) })))
  .handler(({ data }) => runAdmin((admin) => setWorkspaceRegion(env, admin, data.workspaceId, data.region)));

export const setSendingPausedFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ workspaceId: z.string().min(1), paused: z.boolean() })))
  .handler(({ data }) => runAdmin((admin) => setSendingPaused(env, admin, data.workspaceId, data.paused)));

export const setSeparateReputationFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ workspaceId: z.string().min(1), on: z.boolean() })))
  .handler(({ data }) => runAdmin((admin) => setSeparateReputation(env, admin, data.workspaceId, data.on)));

export const setWorkspaceQuotaFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ workspaceId: z.string().min(1), quota: z.number().int().min(0).max(MAX_MONTHLY_QUOTA) })))
  .handler(({ data }) => runAdmin((admin) => setWorkspaceQuota(env, admin, data.workspaceId, data.quota)));

export const setWorkspaceDailyQuotaFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ workspaceId: z.string().min(1), quota: z.number().int().min(0).max(MAX_MONTHLY_QUOTA) })))
  .handler(({ data }) => runAdmin((admin) => setWorkspaceDailyQuota(env, admin, data.workspaceId, data.quota)));
export const setWorkspaceInviteCapFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ workspaceId: z.string().min(1), cap: z.number().int().min(1).max(MAX_INVITES_PER_DAY) })))
  .handler(({ data }) => runAdmin((admin) => setWorkspaceInviteCap(env, admin, data.workspaceId, data.cap)));

export const setWorkspacePersonalReadFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ workspaceId: z.string().min(1), allowed: z.boolean() })))
  .handler(({ data }) => runAdmin((admin) => setWorkspacePersonalRead(env, admin, data.workspaceId, data.allowed)));

export const rebuildMailListFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ workspaceId: z.string().min(1) })))
  .handler(({ data }) => runAdmin((admin) => rebuildMailList(env, admin, data.workspaceId)));
export const setAudienceBindingFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ workspaceId: z.string().min(1), appId: z.string().min(1), binding: z.enum(AUDIENCE_BINDINGS) })))
  .handler(({ data }) => runAdmin((admin) => setAudienceBinding(env, admin, data.workspaceId, data.appId, data.binding)));

export const fetchWorkspaceHealth = createServerFn({ method: "GET" })
  .validator(validate(z.object({ workspaceId: z.string().min(1) })))
  .handler(({ data }) => runAdmin(() => workspaceHealth(env, data.workspaceId), { write: false }));
export const setHealthOverrideFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ workspaceId: z.string().min(1), on: z.boolean() })))
  .handler(({ data }) => runAdmin((admin) => setHealthOverride(env, admin, data.workspaceId, data.on)));

export const fetchAccessRequests = createServerFn({ method: "GET" }).handler(() => runAdmin(() => listAccessRequests(env), { write: false }));

export const decideAccessRequestFn = createServerFn({ method: "POST" })
  .validator(validate(z.object({ id: z.string().min(1), decision: z.enum(["approved", "declined"]) })))
  .handler(({ data }) => runAdmin((admin) => decideAccessRequest(env, admin, data.id, data.decision)));
