import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";
import { requestHealthReview, sendingHealth } from "../services/sending-health";
import { read, run } from "./guard";
import { READ, WRITE } from "./needs";

// Null means the role cannot read campaigns, so it sees no sending notice.
export const fetchSendingHealth = createServerFn({ method: "GET" }).handler(() => read(READ("campaign", "read"), (p) => sendingHealth(env, p)));
export const requestHealthReviewFn = createServerFn({ method: "POST" }).handler(() => run(WRITE("sending", "write"), (p) => requestHealthReview(env, p)));
