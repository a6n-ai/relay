import type { McpServer } from "@modelcontextprotocol/server";
import { eq } from "drizzle-orm";
import { createWorkspaceFor } from "../../services/workspaces";
import { securityDb } from "../../db/security/client";
import { user } from "../../db/security/schema";
import { getOverview } from "../../services/overview";
import { name } from "../../services/schemas";
import { slugSchema } from "../../shared/schemas";
import { workspacesOf } from "../caller";
import { personTool, READ, type ToolCtx, workspaceTool } from "../tool";

export function accountTools(server: McpServer, ctx: ToolCtx): void {
  const { env, caller } = ctx;
  personTool(
    server,
    ctx,
    "whoami",
    { title: "Who am I", description: "The signed-in person, their workspaces and their role in each. Call this first.", scope: "relay:read" },
    async () => {
      const [me] = await securityDb(env).select({ name: user.name, email: user.email }).from(user).where(eq(user.id, caller.userId));
      return { person: me, allowed: [...caller.scopes].filter((s) => s.startsWith("relay:")), workspaces: await workspacesOf(env, caller) };
    },
  );
  personTool(
    server,
    ctx,
    "create_workspace",
    {
      title: "Create workspace",
      description: "Creates a workspace owned by the person. A workspace holds apps, domains, mailboxes and people.",
      scope: "relay:write",
      input: { name, slug: slugSchema.describe("Lowercase letters, numbers and hyphens, such as northwind") },
    },
    (input) => createWorkspaceFor(env, caller.userId, input),
  );
  workspaceTool(
    server,
    ctx,
    "get_overview",
    { title: "Workspace overview", description: "Sending totals, problems and setup progress for a workspace.", scope: "relay:read", need: READ("log", "read") },
    (p) => getOverview(env, p),
  );
}
