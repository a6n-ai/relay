import { AppWindowIcon, Building2Icon, ContactIcon, LayoutTemplateIcon, MailIcon, MegaphoneIcon, UsersIcon, WorkflowIcon, type LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { MessageLog } from "./message-log";
import { useTabs } from "./use-tabs";

// Column names are the console's own (src/routes/_app). Rows are made up, and the caption says so.
// Messages has no rows here: it is drawn by MessageLog.
type Area = { name: string; line: string; cols?: readonly string[]; rows?: readonly (readonly string[])[] };
const AREAS: readonly Area[] = [
  {
    name: "Messages",
    line: "Every email your apps sent. Choose one to see its timeline.",
  },
  {
    name: "Campaigns",
    line: "Write one email, pick the lists, and send it now or later. Pause it while it runs.",
    cols: ["Name", "Status", "App", "Recipients"],
    rows: [
      ["Spring sale", "Sending", "Store", "412"],
      ["April newsletter", "Scheduled", "Store", "388"],
      ["Price change", "Draft", "Billing", "0"],
    ],
  },
  {
    name: "Automations",
    line: "Someone joins a list, and a template goes out. Right away, or up to 720 hours later.",
    cols: ["Name", "List", "Delay", "Enabled"],
    rows: [
      ["Welcome email", "New customers", "Right away", "Yes"],
      ["First check-in", "New customers", "After 24 hours", "Yes"],
    ],
  },
  {
    name: "Lists",
    line: "Contacts, and a record of how each list got their consent.",
    cols: ["Name", "App", "Contacts", "Consent"],
    rows: [
      ["New customers", "Store", "412", "Customer (purchase)"],
      ["Newsletter", "Store", "388", "Opted in"],
      ["Spring fair", "Store", "57", "Event sign-up"],
    ],
  },
  {
    name: "Templates",
    line: "Reusable email with merge fields and a live preview.",
    cols: ["Name", "App", "Event", "Enabled"],
    rows: [
      ["Receipt", "Store", "order.paid", "Yes"],
      ["Welcome", "Store", "user.created", "Yes"],
      ["Trial ending", "Billing", "trial.ending", "No"],
    ],
  },
  {
    name: "Apps",
    line: "One per product that sends. Each has its own keys, senders and webhooks.",
    cols: ["Name", "Short name", "Addresses", "Live keys"],
    rows: [
      ["Store", "store", "3", "2"],
      ["Billing", "billing", "1", "1"],
    ],
  },
  {
    name: "Workspaces",
    line: "A team’s own domains, apps, lists and people. Switch between the ones you belong to.",
    cols: ["Workspace", "Role"],
    rows: [
      ["Northwind", "Owner"],
      ["Harbour Books", "Billing"],
    ],
  },
  {
    name: "Team",
    line: "Invite people as owner, admin, member or billing, with a mailbox on your domain if they need one.",
    cols: ["Name", "Email", "Role", "Mailbox"],
    rows: [
      ["Ada", "ada@northwind.test", "Owner", "Open"],
      ["Sam", "sam@northwind.test", "Member", "Open"],
      ["Lee", "lee@northwind.test", "Billing", "None"],
    ],
  },
];
const IDS = AREAS.map((a) => a.name.toLowerCase());
const ICONS: Record<string, LucideIcon> = {
  Messages: MailIcon,
  Campaigns: MegaphoneIcon,
  Automations: WorkflowIcon,
  Lists: ContactIcon,
  Templates: LayoutTemplateIcon,
  Apps: AppWindowIcon,
  Workspaces: Building2Icon,
  Team: UsersIcon,
};

/** A campaign's way from draft to sent. */
const STAGES = ["Draft", "Scheduled", "Sending", "Sent"];

function Stage({ at }: { at: number }) {
  return (
    <span className="stage" aria-hidden style={{ "--at": at } as CSSProperties}>
      {STAGES.map((s) => (
        <span key={s} />
      ))}
    </span>
  );
}

function Table({ cols, rows }: Required<Pick<Area, "cols" | "rows">>) {
  return (
    <table>
      <caption>Example data</caption>
      <thead>
        <tr>
          {cols.map((c) => (
            <th key={c} scope="col">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r[0]}>
            {r.map((cell, n) => (
              <td key={cols[n]} data-status={cols[n] === "Status" ? cell : undefined}>
                {cols[n] === "Status" && STAGES.includes(cell) ? <Stage at={STAGES.indexOf(cell)} /> : null}
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ConsoleTour() {
  const tabs = useTabs(IDS);
  return (
    <div className="areas">
      <div role="tablist" aria-label="Areas of the console">
        {AREAS.map((a, i) => {
          const Icon = ICONS[a.name];
          return (
            <button key={a.name} {...tabs.tab(i)}>
              <Icon aria-hidden />
              {a.name}
            </button>
          );
        })}
      </div>
      <div className="panels">
        {AREAS.map((a, i) => (
          <div key={a.name} {...tabs.panel(i)} tabIndex={0}>
            <p>{a.line}</p>
            {a.cols && a.rows ? <Table cols={a.cols} rows={a.rows} /> : <MessageLog />}
          </div>
        ))}
      </div>
    </div>
  );
}
