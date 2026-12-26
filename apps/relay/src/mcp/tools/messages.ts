import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { ownApp } from "../../services/apps";
import { getMessage, listMessages } from "../../services/inbox";
import { sendMessage, sendTemplateMessage } from "../../services/messages";
import { id } from "../../services/schemas";
import { SHOWN_STATUSES } from "../../shared/mail";
import { sendBody, templateSendSchema } from "../../shared/schemas";
import { READ, type ToolCtx, WRITE, workspaceTool } from "../tool";

const appId = id.describe("App id from list_apps");
const key = z.string().min(1).max(200).describe("A unique id for this email. Repeat the same value when retrying, so it is never sent twice.");

export function messageTools(server: McpServer, ctx: ToolCtx): void {
  const { env } = ctx;
  // The same permission as creating an API key, which can send anything the app can.
  const SEND = WRITE("tenant", "write");

  workspaceTool(
    server,
    ctx,
    "send_email",
    {
      title: "Send email",
      description: "Sends one email from an app to one person. Use stream transactional for receipts, codes and replies. Marketing email must contain {{unsubscribe_url}} in both html and text. Returns the message id: call get_message to see whether it was delivered.",
      scope: "relay:send",
      need: SEND,
      input: { appId, ...sendBody.shape, idempotencyKey: key },
    },
    async (p, { appId: app, ...input }) => {
      await ownApp(env, p, app, { writable: true });
      return sendMessage(env, { ...p, appId: app }, sendBody.parse(input));
    },
  );
  workspaceTool(
    server,
    ctx,
    "send_template_email",
    { title: "Send template email", description: "Sends one email made from a saved template.", scope: "relay:send", need: SEND, input: { appId, ...templateSendSchema.shape, idempotencyKey: key } },
    async (p, { appId: app, ...input }) => {
      await ownApp(env, p, app, { writable: true });
      return sendTemplateMessage(env, { ...p, appId: app }, templateSendSchema.parse(input));
    },
  );
  workspaceTool(
    server,
    ctx,
    "list_messages",
    {
      title: "List messages",
      description: "Email that was sent, newest first, with its status. Pass nextCursor back as cursor for the next page.",
      scope: "relay:read",
      need: READ("log", "read"),
      input: { appId: appId.optional(), status: z.enum(SHOWN_STATUSES).optional(), email: z.string().max(254).optional().describe("Only this recipient"), cursor: z.string().max(64).optional() },
    },
    (p, input) =>
      listMessages(env, p, {
        direction: "out",
        appId: input.appId,
        status: input.status === "opened" ? "sent" : input.status,
        opened: input.status === "opened" ? true : input.status === "sent" ? false : undefined,
        email: input.email,
        cursor: input.cursor,
      }),
  );
  workspaceTool(server, ctx, "get_message", { title: "Get message", description: "One email with its content and everything that happened to it.", scope: "relay:read", need: READ("log", "read"), input: { messageId: id } }, (p, input) => getMessage(env, p, input.messageId, { images: false }));
}
