import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { handleMcp } from "../mcp/server";

const handle = ({ request }: { request: Request }) => handleMcp(env, request);

export const Route = createFileRoute("/mcp")({
  server: { handlers: { GET: handle, POST: handle, DELETE: handle } },
});
