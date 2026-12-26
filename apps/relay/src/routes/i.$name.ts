import { createFileRoute } from "@tanstack/react-router";
import { env } from "cloudflare:workers";
import { serveImage } from "../services/images";

// Images inside sent emails. Public by design.
export const Route = createFileRoute("/i/$name")({
  server: { handlers: { GET: ({ params }) => serveImage(env, params.name) } },
});
