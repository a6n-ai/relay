import { MAIL_TABS, type MailTab } from "../../shared/mail";
import { oneOf, str } from "../lib/route-search";

export type MailSearch = {
  tab: MailTab;
  thread?: string;
  campaign?: string;
  appId?: string;
  addressId?: string;
  cursor?: string;
};

export function parseMailSearch(raw: Record<string, unknown>): MailSearch {
  return {
    tab: oneOf(MAIL_TABS, raw.tab) ?? "all",
    thread: str(raw.thread),
    campaign: str(raw.campaign),
    appId: str(raw.appId),
    addressId: str(raw.addressId),
    cursor: str(raw.cursor),
  };
}

// What the list depends on. The open conversation is left out: choosing one must not reload the list.
export function mailListDeps(s: MailSearch) {
  return { tab: s.tab, appId: s.appId, addressId: s.addressId, cursor: s.cursor };
}
