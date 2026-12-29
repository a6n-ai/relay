import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { HStack, Layout, LayoutContent, LayoutHeader, LayoutPanel, StackItem, VStack } from "@astryxdesign/core/Layout";
import { ResizeHandle, useResizable } from "@astryxdesign/core/Resizable";
import { Section } from "@astryxdesign/core/Section";
import { pixel, Table, type TableColumn, type TablePlugin, useTableGroupedRows, useTableSelection, useTableSelectionState, useTableSortable, useTableStickyColumns } from "@astryxdesign/core/Table";
import { Heading, Text } from "@astryxdesign/core/Text";
import { useToast } from "@astryxdesign/core/Toast";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import type { Facet } from "@foundry/ui/admin/filters";
import Bookmark from "lucide-react/icons/bookmark";
import BookmarkPlus from "lucide-react/icons/bookmark-plus";
import Ellipsis from "lucide-react/icons/ellipsis";
import { type ReactNode, useState } from "react";
import { usePhone } from "../lib/use-phone";
import { DetailPane } from "../page/detail-pane";
import { downloadCsv, toCsv } from "./export-csv";
import { FilterBar } from "./filter-bar";
import { SavedViewForm, SavedViewsBar } from "./saved-views";
import { styles } from "./styles";
import type { DataColumn, Filters, Row, RowAction, SavedView, StickyEdge, ViewState } from "./types";
import { useSavedViews } from "./use-saved-views";
import { ViewOptions } from "./view-options";

const COMPACT_SURFACE_QUERY = "(max-width: 768px), (max-width: 1024px) and (pointer: coarse) and (hover: none)";
// Row keys the grouping plugin gives its section headings.
const GROUP_ROW_KEY_PREFIX = "__group_";
const NO_ROWS: Data[] = [];

type Data = Record<string, unknown> & { id: string };

type Props<T extends Row> = {
  /** Names the export file. */
  name: string;
  /** Where saved views are kept in this browser. */
  storageKey: string;
  title: string;
  description?: string;
  action?: ReactNode;
  /** Already narrowed by `filters` and `query`. */
  rows: T[];
  columns: DataColumn<T>[];
  facets: Facet[];
  filters: Filters;
  onFilter: (next: Filters) => void;
  /** Leads the filter row: what the whole list is read from. */
  scope?: ReactNode;
  searchLabel: string;
  query: string;
  onQuery: (query: string) => void;
  /** More rows exist on the server than are loaded here. */
  hasMore: boolean;
  rowLabel: (row: T) => string;
  rowActions?: RowAction<T>[];
  detail: (row: T) => ReactNode;
  empty: ReactNode;
  before?: ReactNode;
  after?: ReactNode;
};

// Astryx's table-filter template with its demo data taken out: a list passes rows, columns, filters and details in.
export function DataTable<T extends Row>(props: Props<T>) {
  const { rows, columns, facets, filters, onFilter, query, onQuery, rowLabel, rowActions = [], detail, hasMore } = props;
  const isCompact = useMediaQuery(COMPACT_SURFACE_QUERY);
  const phone = usePhone();
  const toast = useToast();

  const defaults: ViewState = { columnKeys: columns.map((c) => c.key), density: "balanced", stickyStart: "none", stickyEnd: "none", grouping: "none" };
  // Null until the reader changes something, so a column that only appears later is still shown.
  const [chosen, setChosen] = useState<ViewState | null>(null);
  const view = chosen ?? defaults;

  const { views, save } = useSavedViews(props.storageKey);
  const [isViewsBarOpen, setIsViewsBarOpen] = useState(false);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [form, setForm] = useState<{ editing: SavedView | null } | null>(null);

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<{ sortKey: string; direction: "ascending" | "descending" }[]>([]);
  const detailWidth = useResizable({ defaultSize: 380, minSize: 320, maxSize: 560 });

  const search = (next: string) => {
    setActiveViewId(null);
    onQuery(next);
  };
  const filter = (next: Filters) => {
    setActiveViewId(null);
    onFilter(next);
  };
  const changeView = (next: ViewState) => {
    if (next.grouping !== view.grouping) setCollapsed(new Set());
    setChosen(next);
    setActiveViewId(null);
  };
  const applyView = (saved: SavedView | null) => {
    setActiveViewId(saved?.id ?? null);
    onQuery(saved?.query ?? "");
    onFilter(saved?.filters ?? {});
    if (saved) {
      setChosen(saved.view);
      setCollapsed(new Set());
    }
  };
  const store = (next: SavedView[]) => {
    if (!save(next)) toast({ body: "This browser is not storing data, so the view is gone when you close the tab.", type: "error" });
  };

  // Columns in the reader's order. A saved view may name a column this screen no longer shows.
  const shown = (phone ? columns.filter((c) => c.phone).map((c) => c.key) : view.columnKeys).map((key) => columns.find((c) => c.key === key)).filter((c): c is DataColumn<T> => Boolean(c));
  const groupColumn = columns.find((c) => c.key === view.grouping && c.group);
  const groupOf = (row: T) => groupColumn?.group?.(row) ?? "";

  // Sorting and grouping work on the rows loaded here, like search and the filters.
  const sorted = [...rows].sort((a, b) => {
    const byGroup = groupOf(a).localeCompare(groupOf(b));
    if (byGroup) return byGroup;
    for (const { sortKey, direction } of sort) {
      const value = columns.find((c) => c.key === sortKey)?.sortValue;
      if (!value) continue;
      const [x, y] = [value(a), value(b)];
      const by = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      if (by) return direction === "ascending" ? by : -by;
    }
    return 0;
  });
  const data = sorted as unknown as Data[];
  const source = (item: Data) => item as unknown as T;
  // A row that filtering or a reload removed is no longer selected or open.
  const selected = sorted.filter((r) => selectedKeys.has(r.id));
  const active = sorted.find((r) => r.id === activeId) ?? null;

  const { selectionConfig } = useTableSelectionState({ data, idKey: "id", selectedKeys, setSelectedKeys });
  // Row background already means "open in the panel", so a ticked box must not claim it too.
  const selection = useTableSelection<Data>({ ...selectionConfig, getRowLabel: (item: Data) => rowLabel(source(item)), hasRowHighlight: false });
  const sortable = useTableSortable<Data>({ sort, onSortChange: setSort, allowUnsortedState: true, isMultiSortEnabled: true });
  const edge = (value: StickyEdge, fromEnd: boolean) => {
    const count = isCompact || value === "none" ? 0 : value === "one" ? 1 : 2;
    const keys = shown.map((c) => c.key);
    return count ? (fromEnd ? keys.slice(-count) : keys.slice(0, count)) : [];
  };
  const sticky = useTableStickyColumns<Data>({ startKeys: edge(view.stickyStart, false), endKeys: edge(view.stickyEnd, true) });
  const { plugin: groupPlugin, data: groupedRows, idKey: groupRowKey } = useTableGroupedRows<Data>({
    data: groupColumn ? data : NO_ROWS,
    groupBy: (item: Data) => groupOf(source(item)),
    collapsedGroups: collapsed,
    onToggleGroup: (key: string) =>
      setCollapsed((current) => {
        const next = new Set(current);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    getRowKey: (item: Data) => item.id,
    groupOrder: [...new Set(sorted.map(groupOf))],
  });
  const isHeading = (item: Data) => Boolean(groupColumn) && groupRowKey(item).startsWith(GROUP_ROW_KEY_PREFIX);
  // A section heading is a synthetic row: its cells are thrown away, and must not read fields it does not have.
  const grouped: TablePlugin<Data> = {
    ...groupPlugin,
    transformColumns: (cols) => cols.map((col) => (col.renderCell ? { ...col, renderCell: (item: Data) => (isHeading(item) ? null : col.renderCell!(item)) } : col)),
  };
  // A click on the row, not on a control in it, opens the details.
  const activation: TablePlugin<Data> = {
    transformBodyRow: (rowProps, item) => {
      if (isHeading(item)) return rowProps;
      const isActive = item.id === activeId;
      return {
        ...rowProps,
        htmlProps: {
          ...rowProps.htmlProps,
          tabIndex: 0,
          "aria-current": isActive ? true : undefined,
          onClick: (event) => {
            if (!(event.target as HTMLElement).closest("input,button,a,select,textarea,label,[role=menuitem]")) setActiveId(item.id);
          },
          onKeyDown: (event) => {
            if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
            event.preventDefault();
            setActiveId(item.id);
          },
        },
        xstyle: isActive ? [...rowProps.xstyle, styles.clickableRow, styles.activeRow] : [...rowProps.xstyle, styles.clickableRow],
      };
    },
  };

  const numbers = new Map(sorted.map((r, i) => [r.id, i + 1]));
  const tableColumns: TableColumn<Data>[] = [
    { key: "__index", header: "#", width: pixel(48), renderCell: (item) => <Text type="supporting" color="secondary" hasTabularNumbers>{numbers.get(item.id)}</Text> },
    ...shown.map((c): TableColumn<Data> => ({ key: c.key, header: c.header, width: c.width, align: c.align, sortable: Boolean(c.sortValue), renderCell: (item) => c.cell(source(item)) })),
    ...(rowActions.length
      ? [{
          key: "__actions",
          header: "",
          width: pixel(64),
          align: "end" as const,
          renderCell: (item: Data) => (
            <DropdownMenu
              hasChevron={false}
              button={{ label: `${rowLabel(source(item))} actions`, icon: <Icon icon={Ellipsis} size="sm" />, isIconOnly: true, variant: "ghost", size: "sm" }}
              items={rowActions.filter((a) => !a.hidden?.(source(item))).map((a) => ({ label: a.label, onClick: () => a.onClick(source(item)) }))}
            />
          ),
        }]
      : []),
  ];

  const count = `${sorted.length} ${sorted.length === 1 ? "result" : "results"}${hasMore ? " on this page" : ""}`;
  const panel = active ? <DetailPane title={rowLabel(active)} body={detail(active)} onClose={() => setActiveId(null)} /> : null;

  return (
    // The header bar above is 3.6rem.
    <div className="h-[calc(100dvh-3.6rem)]">
      <Layout
        height="fill"
        padding={0}
        xstyle={styles.pageShell}
        end={
          active && !isCompact ? (
            <>
              <ResizeHandle resizable={detailWidth.props} isReversed isAlwaysVisible={false} label="Resize details" />
              <LayoutPanel resizable={detailWidth.props} hasDivider padding={0} label={`${rowLabel(active)} details`}>
                {panel}
              </LayoutPanel>
            </>
          ) : undefined
        }
        header={
          <LayoutHeader hasDivider label={`${props.title} filters and table actions`}>
            <Section variant="transparent" padding={4} xstyle={styles.toolbarContainer}>
              <VStack gap={4}>
                <HStack gap={3} vAlign="center" wrap="wrap">
                  <StackItem size="fill">
                    <Heading level={1}>{props.title}</Heading>
                    {props.description ? (
                      <Text as="p" type="supporting" color="secondary">
                        {props.description}
                      </Text>
                    ) : null}
                  </StackItem>
                  {props.action}
                </HStack>
                {selected.length ? (
                  <HStack gap={3} vAlign="center" minHeight={32} role="toolbar" aria-label="Selected rows">
                    <Text type="label">{selected.length} selected</Text>
                    <Button label="Export CSV" variant="secondary" size="sm" onClick={() => downloadCsv(props.name, toCsv(selected, columns))} />
                    <Button label="Clear selection" variant="ghost" size="sm" onClick={() => setSelectedKeys(new Set())} />
                  </HStack>
                ) : (
                  <HStack gap={3} vAlign="center" wrap="wrap">
                    <StackItem size="fill" xstyle={styles.toolbarPrimary}>
                      {isViewsBarOpen ? (
                        <SavedViewsBar views={views} activeId={activeViewId} onApply={applyView} onEdit={(editing) => setForm({ editing })} />
                      ) : (
                        <FilterBar scope={props.scope}
                          searchLabel={props.searchLabel}
                          query={query}
                          onQuery={search}
                          facets={facets}
                          filters={filters}
                          onFilter={filter}
                          onClear={() => {
                            search("");
                            filter({});
                          }}
                          count={count}
                          isCompact={isCompact}
                        />
                      )}
                    </StackItem>
                    <HStack gap={3} vAlign="center" xstyle={styles.toolbarEnd}>
                      {isViewsBarOpen ? null : (
                        <>
                          {phone ? null : (
                            <ViewOptions view={view} onChange={changeView} columns={columns} locked={columns.filter((c) => c.locked).map((c) => c.key)} defaults={defaults.columnKeys} groupable={columns.filter((c) => c.group)} isCompact={isCompact} />
                          )}
                          <IconButton label="Create saved view" tooltip="Create saved view" variant="ghost" size="sm" icon={<Icon icon={BookmarkPlus} size="sm" />} onClick={() => setForm({ editing: null })} />
                        </>
                      )}
                      <ToggleButton label="Saved views" tooltip="Saved views" isIconOnly size="sm" isPressed={isViewsBarOpen} icon={<Icon icon={Bookmark} size="sm" />} onPressedChange={setIsViewsBarOpen} />
                    </HStack>
                  </HStack>
                )}
              </VStack>
            </Section>
          </LayoutHeader>
        }
        content={
          <LayoutContent padding={4} label={props.title}>
            {props.before}
            {sorted.length ? (
              <Table<Data>
                data={groupColumn ? groupedRows : data}
                columns={tableColumns}
                idKey={groupColumn ? groupRowKey : "id"}
                density={view.density}
                dividers="rows"
                hasHover
                // One line per cell, so every row is the same height.
                textOverflow="truncate"
                // A phone keeps its width for the name and status, so no tick boxes there.
                plugins={{ ...(phone ? null : { selection }), sortable, sticky, activation, ...(groupColumn ? { grouped } : null) }}
                rowCount={sorted.length}
              />
            ) : (
              props.empty
            )}
            {props.after}
          </LayoutContent>
        }
      />
      {isCompact ? (
        <BottomSheet isOpen={Boolean(active)} onOpenChange={(open) => !open && setActiveId(null)} label={active ? rowLabel(active) : "Details"} height="tall" padding={0}>
          {panel}
        </BottomSheet>
      ) : null}
      {form ? (
        <SavedViewForm
          title={form.editing ? "Edit saved view" : "Create saved view"}
          name={form.editing?.name ?? ""}
          isCompact={isCompact}
          onClose={() => setForm(null)}
          onSave={(name) => {
            if (form.editing) store(views.map((v) => (v.id === form.editing!.id ? { ...v, name } : v)));
            else {
              const saved = { id: crypto.randomUUID(), name, view, filters, query };
              store([...views, saved]);
              setActiveViewId(saved.id);
              setIsViewsBarOpen(true);
            }
            setForm(null);
          }}
          onDelete={
            form.editing
              ? () => {
                  store(views.filter((v) => v.id !== form.editing!.id));
                  setActiveViewId(null);
                  setForm(null);
                }
              : undefined
          }
        />
      ) : null}
    </div>
  );
}
