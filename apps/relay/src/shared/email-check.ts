import type { ShowTarget } from "@foundry/editor/protocol";

/** One thing to fix or look at. `blocking` ones stop publishing or sending, `apps` ones work only in some email apps. */
export type EmailCheck = { id: string; blocking: boolean; apps?: true; text: string; target?: ShowTarget };
/** How the email is listed in an inbox, with sample details filled in. */
export type InboxLook = { from: string | null; subject: string; preview: string };
/** `inbox` is null for a web page, which no inbox segments. */
export type EmailChecks = { checks: EmailCheck[]; inbox: InboxLook | null };
