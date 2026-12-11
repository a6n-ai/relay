import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import type { ReactNode } from "react";
import { NativeSelect } from "./native-select";
import { statusLabel, type Status } from "./status-badge";

export const CAMPAIGN_STATUSES: Status[] = ["draft", "scheduled", "sending", "paused", "sent", "cancelled"];

export function CampaignFilters({
  search,
  onSearch,
  status,
  onStatus,
  action,
}: {
  search: string;
  onSearch: (value: string) => void;
  status: string;
  onStatus: (value: string) => void;
  action: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor="relay-campaigns-search">Search</Label>
        <Input
          id="relay-campaigns-search"
          type="search"
          value={search}
          maxLength={100}
          placeholder="Search campaigns"
          onChange={(e) => onSearch(e.target.value)}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="relay-campaigns-status">Status</Label>
        <NativeSelect id="relay-campaigns-status" value={status} onChange={(e) => onStatus(e.target.value)}>
          <option value="">All statuses</option>
          {CAMPAIGN_STATUSES.map((s) => (
            <option key={s} value={s}>
              {statusLabel(s)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="ml-auto">{action}</div>
    </div>
  );
}
