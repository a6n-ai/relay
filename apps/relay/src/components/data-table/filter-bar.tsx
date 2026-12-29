import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Layout";
import { Link } from "@astryxdesign/core/Link";
import { type OverflowItem, OverflowList } from "@astryxdesign/core/OverflowList";
import { Popover } from "@astryxdesign/core/Popover";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import type { Facet } from "@foundry/ui/admin/filters";
import { type ReactNode, useState } from "react";
import { SearchInput } from "../kit/toolbar";
import { styles } from "./styles";
import type { Filters } from "./types";

/** The clauses the row could not fit, behind one trigger. */
function FilterOverflow({ items, isCompact }: { items: OverflowItem[]; isCompact: boolean }) {
  const [isOpen, setIsOpen] = useState(false);
  const label = `${items.length} more ${items.length === 1 ? "filter" : "filters"}`;
  const body = (
    <VStack gap={2} padding={isCompact ? 4 : 0} paddingBlockStart={0}>
      {items.map(({ child, index }) => (
        <StackItem key={index} xstyle={styles.overflowItem}>
          {child}
        </StackItem>
      ))}
    </VStack>
  );
  const trigger = <Button label={`+${items.length}`} tooltip={label} aria-label={label} variant="ghost" size="sm" xstyle={[styles.filterChrome, styles.filterSurface]} onClick={isCompact ? () => setIsOpen(true) : undefined} />;
  if (isCompact) {
    return (
      <>
        {trigger}
        <BottomSheet isOpen={isOpen} onOpenChange={setIsOpen} label={label} height="hug" padding={0}>
          {body}
        </BottomSheet>
      </>
    );
  }
  return (
    <Popover placement="below" alignment="end" width={280} label={label} content={body}>
      {trigger}
    </Popover>
  );
}

export function FilterBar({ scope, searchLabel, query, onQuery, facets, filters, onFilter, onClear, count, isCompact }: {
  scope?: ReactNode;
  searchLabel: string;
  query: string;
  onQuery: (query: string) => void;
  facets: Facet[];
  filters: Filters;
  onFilter: (next: Filters) => void;
  onClear: () => void;
  count: string;
  isCompact: boolean;
}) {
  const hasFilters = query !== "" || facets.some((f) => filters[f.key]);
  return (
    <HStack gap={2} vAlign="center" wrap="nowrap" minHeight={32} xstyle={styles.filterRow}>
      <div className="w-32 shrink-0 sm:w-60">
        <SearchInput value={query} onChange={onQuery} placeholder={searchLabel} />
      </div>
      {scope}
      <StackItem xstyle={styles.filterOverflowSlot}>
        <OverflowList behavior="observeParent" gap={2} minVisibleItems={isCompact ? 0 : 1} overflowRenderer={(items) => <FilterOverflow items={items} isCompact={isCompact} />}>
          {facets.map((f) => (
            <Selector
              key={f.key}
              label={`${f.label} filter`}
              isLabelHidden
              placeholder={f.label}
              size="sm"
              hasClear
              hasSearch={f.options.length > 8}
              options={f.options}
              value={filters[f.key] ?? null}
              // Once set, the closed control reads as the whole clause.
              renderValue={(option) => `${f.label} is ${option.label ?? option.value}`}
              controlXstyle={filters[f.key] ? styles.filterFill : undefined}
              onChange={(next) => onFilter({ ...filters, [f.key]: next || undefined })}
            />
          ))}
        </OverflowList>
        <HStack gap={2} vAlign="center" xstyle={styles.filterMeta}>
          <Text type="supporting" color="secondary">
            {count}
          </Text>
          {hasFilters ? (
            <>
              <Text type="supporting" color="secondary">
                •
              </Text>
              <Link type="supporting" onClick={onClear}>
                Clear all
              </Link>
            </>
          ) : null}
        </HStack>
      </StackItem>
    </HStack>
  );
}
