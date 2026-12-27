import { formatDate } from "../lib/format-date";
import { StatusBadge } from "../page/status-badge";
import type { fetchWorkspaces } from "../../console/admin.fns";
import { isSuspended } from "../../shared/limits";

export type PlatformWorkspace = Awaited<ReturnType<typeof fetchWorkspaces>>[number];

export function WorkspaceStatusCell({ w }: { w: PlatformWorkspace }) {
  return isSuspended(w.status) ? (
    <div>
      <StatusBadge status="suspended" />
      {w.suspendedAt && w.inboundUntil && (
        <div className="mt-1 text-xs text-muted-foreground">
          Suspended {formatDate(w.suspendedAt)} · inbound until {formatDate(w.inboundUntil)}
        </div>
      )}
    </div>
  ) : (
    <StatusBadge status={w.sendingPaused ? "paused" : "active"} />
  );
}
