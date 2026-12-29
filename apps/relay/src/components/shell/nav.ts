import type { LucideIcon } from "lucide-react";
import AppWindow from "lucide-react/icons/app-window";
import Globe from "lucide-react/icons/globe";
import Ban from "lucide-react/icons/ban";
import Bot from "lucide-react/icons/bot";
import FileText from "lucide-react/icons/file-text";
import KeyRound from "lucide-react/icons/key-round";
import AtSign from "lucide-react/icons/at-sign";
import ListChecks from "lucide-react/icons/list-checks";
import Mail from "lucide-react/icons/mail";
import MailX from "lucide-react/icons/mail-x";
import Phone from "lucide-react/icons/phone";
import Inbox from "lucide-react/icons/inbox";
import Send from "lucide-react/icons/send";
import SlidersHorizontal from "lucide-react/icons/sliders-horizontal";
import TriangleAlert from "lucide-react/icons/triangle-alert";
import Users from "lucide-react/icons/users";
import UsersRound from "lucide-react/icons/users-round";
import Webhook from "lucide-react/icons/webhook";
import Workflow from "lucide-react/icons/workflow";
import LayoutGrid from "lucide-react/icons/layout-grid";
import UserPlus from "lucide-react/icons/user-plus";
import LayoutDashboard from "lucide-react/icons/layout-dashboard";
import List from "lucide-react/icons/list";
import Megaphone from "lucide-react/icons/megaphone";
import MessageCircle from "lucide-react/icons/message-circle";
import Settings from "lucide-react/icons/settings";
import Tags from "lucide-react/icons/tags";
import Shield from "lucide-react/icons/shield";
import type { FileRouteTypes } from "../../routeTree.gen";
import { allows, type Grants, type Permission } from "../../shared/permissions";
import type { PageOf } from "./page-data";
import { trimSlash } from "../lib/path";

// A nav entry's label is its route's `staticData.title`; `label` is set only where one route has several entries (Inbox/Sent) or the entry names the page differently (General).
type NavLeaf = {
  id: string;
  label?: string;
  icon: LucideIcon;
  to: FileRouteTypes["to"];
  search?: Record<string, string>;
  need?: Permission;
  divider?: true;
};

type Leaf = Omit<NavLeaf, "label"> & { label: string };
export type NavItem = Leaf & { children?: Leaf[] };
export type NavGroup = { id: "work" | "setup" | "platform"; items: NavItem[] };
type CreateItem = {
  id: string;
  label: string;
  find?: string;
  to: FileRouteTypes["to"];
  new?: 1;
  menu?: false;
  need: Permission;
  start?: { icon: LucideIcon; title: string; line: string; cta: string };
};

type RawItem = NavLeaf & { children?: NavLeaf[] };
type RawGroup = { id: NavGroup["id"]; items: RawItem[] };

const NAV: RawGroup[] = [
  {
    id: "work",
    items: [
      { id: "overview", to: "/", icon: LayoutDashboard },
      {
        id: "messages",
        to: "/messages",
        icon: Send,
        children: [
          { id: "inbox", icon: Inbox, label: "Inbox", to: "/mail", need: { mailbox: ["read"] } },
          { id: "sent", icon: Send, label: "Sent", to: "/mail", search: { tab: "sent" }, need: { mailbox: ["read"] } },
          { id: "failures", icon: TriangleAlert, to: "/messages/failures", need: { mailbox: ["read"] }, divider: true },
          { id: "bounces", icon: MailX, to: "/messages/bounces", need: { log: ["read"] } },
          { id: "suppressions", icon: Ban, to: "/messages/suppressions", need: { sending: ["read"] } },
          { id: "campaigns", icon: Megaphone, label: "Campaigns", to: "/mail", search: { tab: "campaigns" }, need: { campaign: ["read"] }, divider: true },
        ],
      },
      {
        id: "whatsapp",
        to: "/whatsapp",
        icon: MessageCircle,
        need: { whatsapp: ["read"] },
      },
      {
        id: "campaigns",
        to: "/campaigns",
        icon: Megaphone,
        children: [
          { id: "campaigns", icon: Megaphone, to: "/campaigns", need: { campaign: ["read"] } },
          { id: "automations", icon: Workflow, to: "/campaigns/automations", need: { campaign: ["read"] } },
        ],
      },
      {
        id: "templates",
        to: "/templates",
        icon: FileText,
        label: "Templates",
        children: [
          { id: "email-templates", icon: Mail, label: "Email templates", to: "/templates", need: { template: ["read"] } },
          { id: "whatsapp-templates", icon: MessageCircle, label: "WhatsApp templates", to: "/templates/whatsapp", need: { whatsapp: ["read"] } },
        ],
      },
      {
        id: "audience",
        to: "/audience",
        icon: Users,
        label: "Audience",
        children: [
          { id: "contacts", icon: Users, to: "/audience", need: { segment: ["read"] } },
          { id: "segments", icon: List, to: "/segments", need: { segment: ["read"] } },
          { id: "topics", icon: Tags, to: "/topics", need: { campaign: ["read"] } },
        ],
      },
    ],
  },
  {
    id: "setup",
    items: [
      { id: "apps", to: "/apps", icon: AppWindow },
      { id: "domains", to: "/domains", icon: Globe, need: { sending: ["write"] } },
      { id: "numbers", to: "/numbers", icon: Phone, need: { whatsapp: ["manage"] } },
      {
        id: "settings",
        to: "/settings",
        icon: Settings,
        children: [
          { id: "general", icon: SlidersHorizontal, label: "General", to: "/settings" },
          { id: "members", icon: Users, to: "/settings/members" },
          { id: "teams", icon: UsersRound, to: "/settings/teams" },
          { id: "roles", icon: KeyRound, to: "/settings/roles", need: { ac: ["read"] } },
          { id: "whatsapp-accounts", icon: MessageCircle, label: "WhatsApp accounts", to: "/settings/whatsapp", need: { whatsapp: ["manage"] } },
          { id: "ai", icon: Bot, label: "AI apps", to: "/settings/ai" },
        ],
      },
    ],
  },
  {
    id: "platform",
    items: [{ id: "admin", to: "/admin", icon: Shield }],
  },
];

// `menu: false` keeps a create out of the Add New menu; `start` puts it on the overview's Get started card.
const CREATE: CreateItem[] = [
  {
    id: "app", label: "App", to: "/apps/new", need: { tenant: ["write"] },
    start: { icon: LayoutGrid, title: "Create an app", line: "An app groups the messages, segments and campaigns you send.", cta: "Create app" },
  },
  {
    id: "domain", label: "Domain", to: "/domains/new", need: { sending: ["write"] },
    start: { icon: Globe, title: "Add a domain", line: "Verify a domain to send from your own address.", cta: "Add domain" },
  },
  { id: "address", label: "Address", to: "/domains/addresses/new", need: { sending: ["write"] } },
  { id: "campaign", label: "Campaign", to: "/campaigns/new", need: { campaign: ["write"] } },
  { id: "segment", label: "Segment", to: "/segments/new", need: { segment: ["write"] } },
  { id: "template", label: "Template", to: "/templates/new", need: { template: ["write"] } },
  { id: "automation", label: "Automation", to: "/campaigns/automations/new", need: { campaign: ["send"] }, menu: false },
  {
    id: "invite", label: "Invite member", find: "Invite a member", to: "/settings/members", new: 1, need: { invitation: ["create"] },
    start: { icon: UserPlus, title: "Invite your team", line: "Give teammates access to this workspace.", cta: "Invite member" },
  },
];

const permitted = (grants: Grants, need?: Permission) => !need || allows(grants, need);

export function visibleNav(grants: Grants, platformAdmin: boolean, hasWorkspace: boolean, pageOf: PageOf): NavGroup[] {
  const label = (leaf: NavLeaf) => leaf.label ?? pageOf(leaf.to)?.title ?? leaf.id;
  return NAV.flatMap((group) => {
    if (group.id === "platform" ? !platformAdmin : !hasWorkspace) return [];
    const items = group.items.flatMap((item): NavItem[] => {
      const named = { ...item, label: label(item) };
      if (!item.children) return permitted(grants, item.need) ? [{ ...named, children: undefined }] : [];
      const children = item.children.filter((child) => permitted(grants, child.need)).map((c) => ({ ...c, label: label(c) }));
      return children.length > 0 ? [{ ...named, children }] : [];
    });
    return items.length > 0 ? [{ ...group, items }] : [];
  });
}

const matchesPath = (pathname: string, to: string) =>
  to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`);

const matchesSearch = (want: Record<string, string> | undefined, have: Record<string, unknown>) =>
  Object.entries(want ?? {}).every(([k, v]) => have[k] === undefined || have[k] === v);

const exactSearchCount = (want: Record<string, string> | undefined, have: Record<string, unknown>) =>
  Object.entries(want ?? {}).filter(([k, v]) => have[k] === v).length;

export function activeNav(
  pathname: string,
  search: Record<string, unknown>,
): { item: string; child?: string } | null {
  const item = NAV.flatMap((g) => g.items)
    .filter((i) => matchesPath(pathname, i.to) || i.children?.some((c) => matchesPath(pathname, c.to)))
    .sort((a, b) => b.to.length - a.to.length)[0];
  if (!item) return null;

  const child = (item.children ?? [])
    .filter((c) => matchesPath(pathname, c.to) && matchesSearch(c.search, search))
    .sort((a, b) => b.to.length - a.to.length || exactSearchCount(b.search, search) - exactSearchCount(a.search, search))[0];
  return child ? { item: item.id, child: child.id } : { item: item.id };
}

/** The side nav icon of the page at this address, or of the section it belongs to. */
export function navIcon(pathname: string, search: Record<string, unknown>): LucideIcon | undefined {
  const active = activeNav(pathname, search);
  const item = NAV.flatMap((g) => g.items).find((i) => i.id === active?.item);
  return item?.children?.find((c) => c.id === active?.child)?.icon ?? item?.icon;
}

export function createItems(grants: Grants, suspended: boolean): CreateItem[] {
  if (suspended) return [];
  return CREATE.filter((c) => allows(grants, c.need));
}

export type SectionTab = { id: string; label: string; icon: LucideIcon; to: FileRouteTypes["to"]; params?: Record<string, string>; search?: Record<string, string>; divider?: true };

type Section = { id: string | null; title: string | null; back: "/" | "/apps" | "/domains"; tabs: SectionTab[]; active: string };

// On a section's own pages (the children of a nav item, one app or one domain) the sidebar drills in and lists these.
// A null title is a record's own name, which the shell fills in.
export function sectionTabs(
  grants: Grants,
  pathname: string,
  search: Record<string, unknown>,
  pageOf: PageOf,
  platformAdmin = false,
  addressDomainId?: string, // an address's own URL does not name its domain
): Section | null {
  const path = trimSlash(pathname);
  const appTabs = /^\/apps\/([^/]+)(?:\/(webhooks|settings))?$/.exec(path);
  if (appTabs && appTabs[1] !== "new") {
    const params = { appId: appTabs[1] };
    const setting = (tab: string, label: string, icon: LucideIcon): SectionTab => ({ id: tab, label, icon, to: "/apps/$appId/settings", params, search: { tab } });
    return {
      id: null,
      title: null,
      back: "/apps",
      tabs: [
        { id: "overview", label: "Overview", icon: LayoutDashboard, to: "/apps/$appId", params },
        { id: "webhooks", label: "Webhooks", icon: Webhook, to: "/apps/$appId/webhooks", params },
        { ...setting("general", "Settings", Settings), divider: true },
        setting("senders", "Senders", AtSign),
        setting("audience", "Customer source", Users),
        ...(permitted(grants, { campaign: ["read"] }) ? [setting("pages", "Unsubscribe page", MailX)] : []),
        setting("advanced", "Advanced", SlidersHorizontal),
      ],
      active: appTabs[2] === "settings" ? String(search.tab ?? "general") : (appTabs[2] ?? "overview"),
    };
  }
  // Adding an address from a domain, or opening one, is still that domain's Addresses page.
  const addingTo = typeof search.domainId === "string" ? search.domainId : undefined;
  const inAddresses = path === "/domains/addresses/new" ? addingTo : /^\/domains\/addresses\/[^/]+$/.test(path) ? addressDomainId : undefined;
  const domainId = inAddresses ?? /^\/domains\/([^/]+)(?:\/bounce)?$/.exec(path)?.[1];
  if (domainId && domainId !== "new") {
    const page = (tab: string, label: string, icon: LucideIcon): SectionTab => ({ id: tab, label, icon, to: "/domains/$domainId", params: { domainId }, search: { tab } });
    return {
      id: null,
      title: null,
      back: "/domains",
      tabs: [
        page("records", "Records", ListChecks),
        page("addresses", "Addresses", AtSign),
        page("bounces", "Bounces", MailX),
        ...(platformAdmin ? [page("settings", "Settings", Settings)] : []),
      ],
      active: inAddresses ? "addresses" : path.endsWith("/bounce") ? "bounces" : String(search.tab ?? "records"),
    };
  }
  const items = NAV.flatMap((g) => g.items);
  // A page below a tab (a team, a campaign) belongs to that tab's section. A message page belongs to Messages, so the sidebar stays on that section while you read one.
  const item = items.find((i) => i.children?.some((c) => matchesPath(path, c.to))) ?? (/^\/messages(\/[^/]+)?$/.test(path) ? items.find((i) => i.id === "messages") : undefined);
  if (!item) return null;
  const tabs = visibleNav(grants, true, true, pageOf).flatMap((g) => g.items).find((i) => i.id === item.id)?.children ?? [];
  if (tabs.length < 2) return null;
  const child = activeNav(path, search)?.child;
  // The delivery log and a single message are where mail an app sent lives, so they read as Sent.
  const logPage = path.startsWith("/messages") && tabs.some((t) => t.id === "sent") ? "sent" : undefined;
  const active = tabs.some((t) => t.id === child) ? (child as string) : (logPage ?? tabs.find((t) => t.to === path)?.id ?? tabs[0].id);
  return { id: item.id, title: item.label ?? pageOf(item.to)?.title ?? item.id, back: "/", tabs, active };
}
