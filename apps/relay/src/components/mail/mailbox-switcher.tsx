import { Avatar } from "@foundry/ui/admin/avatar";
import { Button } from "@foundry/ui/admin/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@foundry/ui/dropdown-menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@foundry/ui/sidebar";
import { Link, useSearch } from "@tanstack/react-router";
import { cn } from "@foundry/ui/cn";
import Check from "lucide-react/icons/check";
import ChevronsUpDown from "lucide-react/icons/chevrons-up-down";
import MailIcon from "lucide-react/icons/mail";
import type { MailTab } from "../../shared/mail";
import type { MailRailView } from "../../shared/views";

const Count = ({ n }: { n: number }) => (n > 0 ? <span className="ml-auto text-xs text-muted-foreground tabular-nums">{n}</span> : null);

// "sidebar" is the shell rail; "page" is the same menu in the list header for screens where the sidebar is a drawer.
export function MailboxSwitcher({ rail, addressId, variant = "sidebar" }: { rail: MailRailView; addressId?: string; variant?: "sidebar" | "page" }) {
  const search = useSearch({ strict: false }) as { tab?: string; appId?: string };
  const tab: MailTab = search.tab === "unread" || search.tab === "sent" ? search.tab : "all";
  const { mailboxes } = rail;
  if (mailboxes.length === 0) return null;
  // A single mailbox gets a plain label, unless the URL filters to one the reader cannot pick: then the menu is the way back to all mail.
  if (mailboxes.length === 1 && (!addressId || addressId === mailboxes[0].id)) {
    return (
      <div className={cn("flex h-9 items-center gap-2 px-2 text-sm", variant === "sidebar" ? "group-data-[collapsible=icon]:hidden" : "rounded-md border border-border")}>
        <Avatar size={24} username={mailboxes[0].email} className="shrink-0" />
        <span className="truncate">{mailboxes[0].email}</span>
      </div>
    );
  }
  const chosen = mailboxes.find((m) => m.id === addressId);
  const to = (id?: string) => ({ tab, appId: search.appId, addressId: id });
  const label = chosen?.email ?? (addressId ? "Other mailbox" : "All mailboxes");
  const menu = (
        <DropdownMenu>
          {variant === "sidebar" ? (
            <DropdownMenuTrigger render={<SidebarMenuButton aria-label="Choose mailbox" className="border border-border" />}>
              {chosen ? <Avatar size={20} username={chosen.email} className="shrink-0" /> : <MailIcon aria-hidden />}
              <span className="min-w-0 flex-1 truncate">{label}</span>
              <ChevronsUpDown className="ml-auto text-muted-foreground" />
            </DropdownMenuTrigger>
          ) : (
            <DropdownMenuTrigger
              render={
                <Button
                  variant="outline"
                  aria-label="Choose mailbox"
                  className="w-full justify-between"
                  prefix={chosen ? <Avatar size={20} username={chosen.email} className="shrink-0" /> : <MailIcon aria-hidden />}
                  suffix={<ChevronsUpDown aria-hidden className="text-muted-foreground" />}
                />
              }
            >
              {label}
            </DropdownMenuTrigger>
          )}
          <DropdownMenuContent align="start" className="min-w-56 transition-none">
            <DropdownMenuItem render={<Link to="/mail" search={to(undefined)} />}>
              <MailIcon aria-hidden />
              <span className="truncate">All mailboxes</span>
              <Count n={rail.unread} />
              {addressId ? null : <Check className="ml-2" />}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {mailboxes.map((m) => (
              <DropdownMenuItem key={m.id} render={<Link to="/mail" search={to(m.id)} />}>
                <Avatar size={20} username={m.email} className="shrink-0" />
                <span className="truncate">{m.email}</span>
                <Count n={m.unread} />
                {m.id === chosen?.id ? <Check className="ml-2" /> : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
  );
  if (variant === "page") return menu;
  return (
    <SidebarMenu className="group-data-[collapsible=icon]:hidden">
      <SidebarMenuItem>{menu}</SidebarMenuItem>
    </SidebarMenu>
  );
}
