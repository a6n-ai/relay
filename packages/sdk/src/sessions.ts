import type { Requester } from "./client";
import type { Session, SessionInput } from "./types";

export const sessions = (r: Requester) => ({
  create: (input: SessionInput) => r<Session>("POST", "/sessions", { body: input }),
});
