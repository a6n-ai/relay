import { ADDRESS_IN_USE_LEAD, APP_HAS_ADDRESSES_LEAD, copyOf, META_REFUSED_CONNECT_LEAD, META_REFUSED_LEAD } from "../../shared/errors";

const FALLBACK = "Something went wrong. Try again.";

// These refusals name the campaigns or addresses in the way, so the server's message is shown as sent.
const SENT_AS_WRITTEN = [ADDRESS_IN_USE_LEAD, APP_HAS_ADDRESSES_LEAD, META_REFUSED_CONNECT_LEAD, META_REFUSED_LEAD];

// The server's fixed copy is mapped to plain words; anything unknown (a network failure, a 500) gets the fallback, never the raw text.
export function errorText(err: unknown, fallback = FALLBACK): string {
  const message = err instanceof Error ? err.message : "";
  if (SENT_AS_WRITTEN.some((lead) => message.startsWith(lead))) return message;
  return copyOf(message) ?? fallback;
}
