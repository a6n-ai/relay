import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { addApp, archiveApp, createKey, listApps, listKeys, revokeKey } from "../../services/apps";
import { addAddress, addDomain, checkDomain, domainRecords, listAddresses, listDomains, removeAddress } from "../../services/domains";
import { id, name } from "../../services/schemas";
import { emailSchema, slugSchema } from "../../shared/schemas";
import { READ, type ToolCtx, WRITE, workspaceTool } from "../tool";

const appId = id.describe("App id from list_apps");

export function setupTools(server: McpServer, ctx: ToolCtx): void {
  const { env } = ctx;
  const APPS = READ("tenant", "read");
  const EDIT_APPS = WRITE("tenant", "write");
  const DOMAINS = READ("sending", "write");
  const EDIT_DOMAINS = WRITE("sending", "write");

  workspaceTool(server, ctx, "list_apps", { title: "List apps", description: "Apps in the workspace. Each app sends its own email and has its own keys.", scope: "relay:read", need: APPS }, (p) => listApps(env, p));
  workspaceTool(server, ctx, "create_app", { title: "Create app", description: "Adds an app to the workspace.", scope: "relay:write", need: EDIT_APPS, input: { name, slug: slugSchema } }, (p, input) => addApp(env, p, { name: input.name, slug: input.slug }));
  workspaceTool(server, ctx, "archive_app", { title: "Archive app", description: "Stops an app from sending. It can be restored in the console.", scope: "relay:write", destructive: true, need: EDIT_APPS, input: { appId } }, (p, input) => archiveApp(env, p, input.appId));
  workspaceTool(server, ctx, "list_api_keys", { title: "List API keys", description: "Names and dates of an app's API keys. The secret is never shown again.", scope: "relay:read", need: APPS, input: { appId } }, (p, input) => listKeys(env, p, input.appId));
  workspaceTool(
    server,
    ctx,
    "create_api_key",
    { title: "Create API key", description: "Makes a key so the app's own code can send email. The secret is returned once: put it in a secret store or .env file, never in source code.", scope: "relay:send", need: EDIT_APPS, input: { appId, name: z.string().trim().min(1).max(32) } },
    (p, input) => createKey(env, p, { appId: input.appId, name: input.name }),
  );
  workspaceTool(server, ctx, "revoke_api_key", { title: "Revoke API key", description: "Turns an API key off at once. Code that uses it stops sending.", scope: "relay:write", destructive: true, need: EDIT_APPS, input: { keyId: id } }, (p, input) => revokeKey(env, p, input.keyId));

  workspaceTool(server, ctx, "list_domains", { title: "List domains", description: "Sending domains and whether each is verified.", scope: "relay:read", need: DOMAINS }, (p) => listDomains(env, p));
  workspaceTool(server, ctx, "add_domain", { title: "Add domain", description: "Adds a domain to send from. Then call get_domain_records and have the person add those DNS records.", scope: "relay:write", need: EDIT_DOMAINS, input: { domain: z.string().trim().max(253).describe("Such as example.com") } }, (p, input) => addDomain(env, p, { domain: input.domain }));
  workspaceTool(server, ctx, "get_domain_records", { title: "Get DNS records", description: "The DNS records for the domain, each with its status. The dkim ones are needed before it can send. The spf ones make bounces and SPF use the domain itself.", scope: "relay:read", need: DOMAINS, input: { domainId: id } }, (p, input) => domainRecords(env, p, input.domainId));
  workspaceTool(server, ctx, "check_domain", { title: "Check domain", description: "Looks up the DNS records now and returns the status. DNS changes can take minutes to hours.", scope: "relay:write", need: EDIT_DOMAINS, input: { domainId: id } }, (p, input) => checkDomain(env, p, input.domainId));

  workspaceTool(server, ctx, "list_addresses", { title: "List addresses", description: "Email addresses set up in the workspace.", scope: "relay:read", need: DOMAINS }, (p) => listAddresses(env, p));
  workspaceTool(
    server,
    ctx,
    "create_address",
    { title: "Create address", description: "Creates an email address on one of the workspace's domains, for one app.", scope: "relay:write", need: EDIT_DOMAINS, input: { appId, email: emailSchema, kind: z.enum(["sender", "inbox", "both"]).default("both").describe("sender only sends, inbox only receives, both does both"), displayName: z.string().trim().max(100).optional() } },
    (p, input) => addAddress(env, p, { appId: input.appId, email: input.email, kind: input.kind, displayName: input.displayName }),
  );
  workspaceTool(server, ctx, "remove_address", { title: "Remove address", description: "Removes an email address. It stops sending and receiving.", scope: "relay:write", destructive: true, need: EDIT_DOMAINS, input: { addressId: id } }, (p, input) => removeAddress(env, p, input.addressId));
}
