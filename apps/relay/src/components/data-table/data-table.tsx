import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { HStack, Layout, LayoutContent, LayoutHeader, LayoutPanel, StackItem, VStack } from "@astryxdesign/core/Layout";
import { ResizeHandle, useResizable } from "@astryxdesign/core/Resizable";
import { Section } from "@astryxdesign/core/Section";
import { Table } from "@astryxdesign/core/Table";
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
import type { DataColumn, Filters, Row, RowAction, SavedView, ViewState } from "./types";
import { useSavedViews } from "./use-saved-views";
import { type Data, useTableView } from "./use-table-view";
import { ViewOptions } from "./view-options";

const COMPACT_SURFACE_QUERY = "(max-width: 768px), (max-width: 1024px) and (pointer: coarse) and (hover: none)";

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

  const detailWidth = useResizable({ defaultSize: 380, minSize: 320, maxSize: 560 });

  const { sorted, selected, active, close, clearSelection, resetGroups, tableProps } = useTableView<T>({
    rows,
    columns,
    view,
    rowLabel,
    isCompact,
    phone,
    actions: rowActions.length
      ? (row) => (
          <DropdownMenu
            hasChevron={false}
            button={{ label: `${rowLabel(row)} actions`, icon: <Icon icon={Ellipsis} size="sm" />, isIconOnly: true, variant: "ghost", size: "sm" }}
            items={rowActions.filter((a) => !a.hidden?.(row)).map((a) => ({ label: a.label, onClick: () => a.onClick(row) }))}
          />
        )
      : undefined,
  });

  const search = (next: string) => {
    setActiveViewId(null);
    onQuery(next);
  };
  const filter = (next: Filters) => {
    setActiveViewId(null);
    onFilter(next);
  };
  const changeView = (next: ViewState) => {
    if (next.grouping !== view.grouping) resetGroups();
    setChosen(next);
    setActiveViewId(null);
  };
  const applyView = (saved: SavedView | null) => {
    setActiveViewId(saved?.id ?? null);
    onQuery(saved?.query ?? "");
    onFilter(saved?.filters ?? {});
    if (saved) {
      setChosen(saved.view);
      resetGroups();
    }
  };
  const store = (next: SavedView[]) => {
    if (!save(next)) toast({ body: "This browser is not storing data, so the view is gone when you close the tab.", type: "error" });
  };

  const count = `${sorted.length} ${sorted.length === 1 ? "result" : "results"}${hasMore ? " on this page" : ""}`;
  const panel = active ? <DetailPane title={rowLabel(active)} body={detail(active)} onClose={close} /> : null;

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
                    <Button label="Clear selection" variant="ghost" size="sm" onClick={clearSelection} />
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
              <Table<Data> {...tableProps} />
            ) : (
              props.empty
            )}
            {props.after}
          </LayoutContent>
        }
      />
      {isCompact ? (
        <BottomSheet isOpen={Boolean(active)} onOpenChange={(open) => !open && close()} label={active ? rowLabel(active) : "Details"} height="tall" padding={0}>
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
