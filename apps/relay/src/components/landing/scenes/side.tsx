import Ban from "lucide-react/icons/ban";
import Inbox from "lucide-react/icons/inbox";
import Megaphone from "lucide-react/icons/megaphone";
import Send from "lucide-react/icons/send";
import TriangleAlert from "lucide-react/icons/triangle-alert";
import Users from "lucide-react/icons/users";

const NAV = [
  ['Inbox', Inbox],
  ['Sent', Send],
  ['Customers', Users],
  ['Failed', TriangleAlert],
  ['Suppressed', Ban],
  ['Campaigns', Megaphone],
] as const

/** The console's Mail menu. */
export function Side({ on }: { on: 'Inbox' | 'Sent' }) {
  return (
    <div className="sc-side">
      <div className="sc-org">
        <span className="sc-tile">NO</span>Northwind
      </div>
      {NAV.map(([label, Icon]) => (
        <div key={label} className="sc-nav" data-on={label === on || undefined}>
          <Icon />
          {label}
        </div>
      ))}
    </div>
  )
}
