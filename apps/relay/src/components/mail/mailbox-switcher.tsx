import { Avatar } from "@astryxdesign/core/Avatar";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { useRouter, useSearch } from "@tanstack/react-router";
import Check from "lucide-react/icons/check";
import MailIcon from "lucide-react/icons/mail";
import type { MailTab } from "../../shared/mail";
import type { MailRailView } from "../../shared/views";

export function MailboxSwitcher({ rail, addressId }: { rail: MailRailView; addressId?: string }) {
  const search = useSearch({ strict: false }) as { tab?: string; appId?: string };
  const router = useRouter();
  const tab: MailTab = search.tab === "unread" || search.tab === "sent" ? search.tab : "all";
  const { mailboxes } = rail;
  if (mailboxes.length === 0) return null;
  // A single mailbox gets a plain label, unless the URL filters to one the reader cannot pick: then the menu is the way back to all mail.
  if (mailboxes.length === 1 && (!addressId || addressId === mailboxes[0].id)) {
    return (
      <div className="flex items-center gap-2 text-sm">
        <Avatar size="sm" name={mailboxes[0].email} />
        <span className="truncate">{mailboxes[0].email}</span>
      </div>
    );
  }
  const chosen = mailboxes.find((m) => m.id === addressId);
  const hrefOf = (id?: string) => router.buildLocation({ to: "/mail", search: { tab, appId: search.appId, addressId: id } } as never).href;
  const label = chosen?.email ?? (addressId ? "Other mailbox" : "All mailboxes");
  const item = (name: string, unread: number, on: boolean, id?: string) => ({
    label: unread > 0 ? `${name} (${unread})` : name,
    href: hrefOf(id),
    endContent: on ? <Check className="size-4" /> : undefined,
  });
  return (
    <DropdownMenu
      button={{ label: "Choose mailbox", variant: "secondary", width: "100%", icon: chosen ? <Avatar size="xsm" name={chosen.email} /> : <MailIcon className="size-4" />, children: label }}
      items={[item("All mailboxes", rail.unread, !addressId), { type: "divider" }, ...mailboxes.map((m) => item(m.email, m.unread, m.id === chosen?.id, m.id))]}
    />
  );
}
