import Ban from "lucide-react/icons/ban";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronsUpDown from "lucide-react/icons/chevrons-up-down";
import Ellipsis from "lucide-react/icons/ellipsis";
import Inbox from "lucide-react/icons/inbox";
import Mail from "lucide-react/icons/mail";
import Megaphone from "lucide-react/icons/megaphone";
import Search from "lucide-react/icons/search";
import Send from "lucide-react/icons/send";
import TriangleAlert from "lucide-react/icons/triangle-alert";
import Users from "lucide-react/icons/users";

const GROUPS = [
  [
    ['Inbox', Inbox],
    ['Sent', Send],
    ['Customers', Users],
  ],
  [
    ['Failed', TriangleAlert],
    ['Suppressed', Ban],
  ],
  [['Campaigns', Megaphone]],
] as const

/** The console's own Mail sidebar, from components/shell. Keep the two alike. */
export function Side({ on }: { on: 'Inbox' | 'Sent' }) {
  return (
    <div className="sc-side">
      <div className="sc-org">
        <span className="sc-tile">NO</span>
        <span className="sc-org-name">
          Northwind
          <span className="sc-role">Owner</span>
        </span>
        <ChevronsUpDown />
      </div>
      <div className="sc-find">
        <Search />
        Find
        <kbd>F</kbd>
      </div>
      <div className="sc-nav sc-back">
        <ChevronLeft />
        Mail
      </div>
      <div className="sc-pick">
        <Mail />
        All mailboxes
        <ChevronsUpDown />
      </div>
      {GROUPS.map((group) => (
        <div key={group[0][0]} className="sc-group">
          {group.map(([label, Icon]) => (
            <div key={label} className="sc-nav" data-on={label === on || undefined}>
              <Icon />
              {label}
              {label === 'Inbox' && <span className="sc-count">1</span>}
            </div>
          ))}
        </div>
      ))}
      <div className="sc-account">
        <span>AD</span>
        ada@northwind.test
        <Ellipsis />
      </div>
    </div>
  )
}
