import { createFileRoute } from "@tanstack/react-router";
import { liveRoute } from "../../../console/live";
import { READ } from "../../../console/needs";

export const Route = createFileRoute("/api/console/live/whatsapp")({
  server: { handlers: { GET: liveRoute("whatsapp", READ("whatsapp", "read")) } },
});
