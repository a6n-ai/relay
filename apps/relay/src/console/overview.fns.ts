import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { read } from "./guard";
import { getOverview } from "../services/overview";

// Every member may open Overview; each card inside is null for a role that cannot use it. Null overall means no active workspace in the session.
export const fetchOverview = createServerFn({ method: "GET" }).handler(() => read({}, (p) => getOverview(env, p)));
