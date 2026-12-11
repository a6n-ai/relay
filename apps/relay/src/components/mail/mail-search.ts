import { MAIL_TABS, type MailTab } from "../../shared/mail";
import { oneOf, str } from "../lib/route-search";

export type MailSearch = {
  tab: MailTab;
  thread?: string;
  appId?: string;
  addressId?: string;
  cursor?: string;
};

export function parseMailSearch(raw: Record<string, unknown>): MailSearch {
  return {
    tab: oneOf(MAIL_TABS, raw.tab) ?? "all",
    thread: str(raw.thread),
    appId: str(raw.appId),
    addressId: str(raw.addressId),
    cursor: str(raw.cursor),
  };
}
