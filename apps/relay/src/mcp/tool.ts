import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { READ, WRITE, type Need } from "../console/needs";
import { logFailure } from "../core/log";
import type { Env } from "../env";
import type { Principal } from "../services/principal";
import type { AiScope } from "../shared/ai-scopes";
import { copyOf, statusOf } from "../shared/errors";
import { actorFor, type Caller, requireScope, ToolError } from "./caller";

export { READ, WRITE };

export type ToolCtx = { env: Env; caller: Caller };

type Shape = z.ZodRawShape;
type Meta<S extends Shape> = {
  title: string;
  description: string;
  input?: S;
  scope: AiScope;
  // A second permission, when the tool does what two of them cover.
  also?: AiScope;
  // Removes something, reaches many people or cannot be undone. The AI must pass confirm: true, which it is told to ask the person about first.
  destructive?: boolean;
};

const CONFIRM = {
  confirm: z.literal(true).describe("Set to true only after the person has clearly agreed to this exact action."),
};
const WORKSPACE = {
  workspace: z.string().max(100).optional().describe("Workspace id or slug from whoami. Needed only when the person has more than one."),
};

const asResult = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value ?? { ok: true }) }] });

function asError(name: string, err: unknown) {
  const status = statusOf(err);
  let text: string;
  if (err instanceof ToolError) text = err.message;
  else if (err instanceof z.ZodError) text = err.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
  else if (status && status < 500) {
    const code = (err as Error).message;
    text = copyOf(code) ? `${copyOf(code)} (${code})` : code;
  } else {
    logFailure(`mcp ${name}`, status ?? 500, err);
    text = "Relay could not finish this. Try again in a minute.";
  }
  return { content: [{ type: "text" as const, text }], isError: true };
}

// A tool about the person, not one workspace.
export function personTool<S extends Shape>(
  server: McpServer,
  ctx: ToolCtx,
  name: string,
  meta: Meta<S>,
  run: (input: z.output<z.ZodObject<S>>) => Promise<unknown>,
): void {
  const read = meta.scope === "relay:read";
  server.registerTool(
    name,
    {
      title: meta.title,
      description: meta.description,
      inputSchema: z.object({ ...meta.input, ...(meta.destructive ? CONFIRM : {}) }),
      annotations: { readOnlyHint: read, destructiveHint: Boolean(meta.destructive), openWorldHint: meta.scope === "relay:send" },
    },
    async (input: unknown) => {
      try {
        requireScope(ctx.caller, meta.scope);
        if (meta.also) requireScope(ctx.caller, meta.also);
        return asResult(await run(input as z.output<z.ZodObject<S>>));
      } catch (err) {
        return asError(name, err);
      }
    },
  );
}

// A tool inside one workspace, run as the person with the same permission the console asks for.
export function workspaceTool<S extends Shape>(
  server: McpServer,
  ctx: ToolCtx,
  name: string,
  meta: Meta<S> & { need: Need },
  run: (p: Principal, input: z.output<z.ZodObject<S>>) => Promise<unknown>,
): void {
  const input = { ...meta.input, ...WORKSPACE } as S & typeof WORKSPACE;
  personTool(server, ctx, name, { ...meta, input }, async (data) => {
    const p = await actorFor(ctx.env, ctx.caller, (data as { workspace?: string }).workspace, meta.need);
    return run(p, data as unknown as z.output<z.ZodObject<S>>);
  });
}
