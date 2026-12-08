"use client";

import { useCallback, useEffect, useState } from "react";
import { UsersIcon } from "lucide-react";
import { Input } from "@foundry/ui/input";
import { Label } from "@foundry/ui/label";
import { Button } from "@foundry/ui/button";
import { Checkbox } from "@foundry/ui/checkbox";
import { Switch } from "@foundry/ui/switch";
import { Skeleton } from "@foundry/ui/skeleton";
import { setLists, withSegment } from "./audience-selection";
import { formatConsentDate } from "./date";

export interface ContactListOption {
  publicId: string;
  name: string;
  consentSource: string;
  consentAt: number;
  memberCount: number;
}

export interface AudienceValue {
  segment?: {
    lastOrderAfter?: number;
    minOrderCount?: number;
    minTotalSpend?: number;
    requireVerifiedPhone?: boolean;
  };
  listIds?: string[];
}

const num = (v: string): number | undefined => {
  const n = Number(v);
  return v.trim() && Number.isFinite(n) ? n : undefined;
};

/**
 * Segment controls + list picker with a live count.
 *
 * The count comes from the same countAudience the send uses, so the number
 * shown here is the number that gets mailed — and the exclusions are spelled
 * out rather than silently applied, because a number that quietly drops people
 * reads as a bug to whoever is watching it.
 */
export function AudienceBuilder({
  lists,
  value,
  onChange,
  requiresVerifiedPhone,
  timeZone,
  hideCount = false,
}: {
  /** The caller shows its own count (the campaign flow's breakdown), so skip this one and its request. */
  hideCount?: boolean;
  lists: ContactListOption[];
  value: AudienceValue;
  onChange: (v: AudienceValue) => void;
  requiresVerifiedPhone: boolean;
  /** App-settings timezone, e.g. "America/Toronto" — dates render UTC-stored data in this zone. */
  timeZone: string;
}) {
  const [count, setCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async (audience: AudienceValue) => {
    setLoading(true);
    try {
      const res = await fetch("/api/notifications/campaigns/audience-count", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(audience),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { count: number };
      setCount(data.count);
    } finally {
      setLoading(false);
    }
  }, []);

  // Debounced so typing a spend threshold does not fire a query per keystroke.
  useEffect(() => {
    if (hideCount) return;
    const t = setTimeout(() => void refresh(value), 400);
    return () => clearTimeout(t);
  }, [value, refresh, hideCount]);

  const setSegment = (patch: NonNullable<AudienceValue["segment"]>) => onChange(withSegment(value, patch));

  const [query, setQuery] = useState("");
  const selected = new Set(value.listIds ?? []);
  const needle = query.trim().toLowerCase();
  const shown = lists.filter((l) => l.name.toLowerCase().includes(needle));
  const shownSelected = shown.filter((l) => selected.has(l.publicId)).length;
  const select = (ids: string[], on: boolean) => onChange({ ...value, listIds: setLists([...selected], ids, on) });

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="minOrderCount">Min orders</Label>
          <Input
            id="minOrderCount"
            inputMode="numeric"
            placeholder="any"
            defaultValue={value.segment?.minOrderCount ?? ""}
            onChange={(e) => setSegment({ minOrderCount: num(e.target.value) })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="minTotalSpend">Min total spend</Label>
          <Input
            id="minTotalSpend"
            inputMode="decimal"
            placeholder="any"
            defaultValue={value.segment?.minTotalSpend ?? ""}
            onChange={(e) => setSegment({ minTotalSpend: num(e.target.value) })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lastOrderAfter">Ordered since</Label>
          <Input
            id="lastOrderAfter"
            type="date"
            defaultValue={
              value.segment?.lastOrderAfter ? new Date(value.segment.lastOrderAfter).toISOString().slice(0, 10) : ""
            }
            onChange={(e) =>
              setSegment({
                lastOrderAfter: e.target.value ? new Date(e.target.value).getTime() : undefined,
              })
            }
          />
        </div>
      </div>

      {requiresVerifiedPhone && (
        <label className="flex items-start gap-2 text-sm">
          <Switch
            checked={value.segment?.requireVerifiedPhone ?? true}
            onCheckedChange={(c) => setSegment({ requireVerifiedPhone: c })}
          />
          <span>
            Only verified phone numbers
            <span className="block text-xs text-muted-foreground">
              An unverified number came off a delivery form and may be mistyped — a marketing
              message would reach someone who never consented.
            </span>
          </span>
        </label>
      )}

      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-3">
          <Label>Contact lists</Label>
          {lists.length > 0 && (
            <span className="text-xs tabular-nums text-muted-foreground">
              {lists.filter((l) => selected.has(l.publicId)).length} of {lists.length} selected
            </span>
          )}
        </div>
        {lists.length === 0 ? (
          <p className="text-sm text-muted-foreground">No contact lists yet.</p>
        ) : (
          <div className="overflow-hidden rounded-lg border">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-3 text-sm font-medium">
                  <Checkbox
                    checked={shown.length > 0 && shownSelected === shown.length}
                    disabled={shown.length === 0}
                    onCheckedChange={(on) => select(shown.map((l) => l.publicId), on === true)}
                  />
                  {needle ? `Select all ${shown.length} shown` : "Select all"}
                </label>
                {selected.size > 0 && (
                  <Button type="button" variant="ghost" onClick={() => onChange({ ...value, listIds: [] })}>
                    Clear
                  </Button>
                )}
              </div>
              <Input
                type="search"
                aria-label="Search lists"
                placeholder="Search lists"
                className="w-full sm:w-56"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {shown.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-muted-foreground">No list matches that name.</p>
            ) : (
              <ul className="max-h-96 divide-y overflow-y-auto">
                {shown.map((l) => (
                  <li key={l.publicId}>
                    <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/40">
                      <Checkbox
                        checked={selected.has(l.publicId)}
                        onCheckedChange={(on) => select([l.publicId], on === true)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{l.name}</span>
                        <span className="block text-xs text-muted-foreground">
                          {l.consentSource.replace(/_/g, " ")} · {formatConsentDate(l.consentAt, timeZone)}
                        </span>
                      </span>
                      <span className="tabular-nums text-muted-foreground">
                        {l.memberCount.toLocaleString("en-US")}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {!hideCount && (
        <div className="flex items-center gap-2 rounded-lg border p-3 text-sm">
          <UsersIcon className="size-4 text-muted-foreground" />
          {loading || count === null ? (
            <Skeleton className="h-4 w-40" />
          ) : (
            <span>
              <span className="font-semibold tabular-nums">{count}</span> recipients after removing
              suppressed addresses, unsubscribes and lapsed consent.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
