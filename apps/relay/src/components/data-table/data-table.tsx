import { BottomSheet } from "@astryxdesign/core/BottomSheet";
import { Button } from "@astryxdesign/core/Button";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Layout, LayoutContent, LayoutPanel } from "@astryxdesign/core/Layout";
import { ResizeHandle, useResizable } from "@astryxdesign/core/Resizable";
import { Table } from "@astryxdesign/core/Table";
import { useToast } from "@astryxdesign/core/Toast";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import type { Facet } from "@foundry/ui/admin/filters";
import Bookmark from "lucide-react/icons/bookmark";
import BookmarkPlus from "lucide-react/icons/bookmark-plus";
import Ellipsis from "lucide-react/icons/ellipsis";
import { type ReactNode, useState } from "react";
import { SearchInput } from "../kit/toolbar";
import { usePhone } from "../lib/use-phone";
import { DetailPane } from "../page/detail-pane";
import { FilterMenu } from "../page/filter-menu";
import { Toolbar } from "../page/toolbar";
import { TableBox } from "./table-box";
import { downloadCsv, toCsv } from "./export-csv";
import { SavedViewForm, SavedViewsBar } from "./saved-views";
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
  /** Names the table for screen readers. */
  title: string;
  /** Already narrowed by `filters` and `query`. */
  rows: T[];
  columns: DataColumn<T>[];
  facets: Facet[];
  filters: Filters;
  onFilter: (next: Filters) => void;
  searchLabel: string;
  query: string;
  onQuery: (query: string) => void;
  /** More rows exist on the server than are loaded here. */
  rowLabel: (row: T) => string;
  rowActions?: RowAction<T>[];
  detail: (row: T) => ReactNode;
  empty: ReactNode;
  before?: ReactNode;
  after?: ReactNode;
};

// Astryx's table-filter template with its demo data taken out: a list passes rows, columns, filters and details in.
export function DataTable<T extends Row>(props: Props<T>) {
  const { rows, columns, facets, filters, onFilter, query, onQuery, rowLabel, rowActions = [], detail } = props;
  const isCompact = useMediaQuery(COMPACT_SURFACE_QUERY);
  const phone = usePhone();
  const toast = useToast();

  const defaults: ViewState = { columnKeys: columns.map((c) => c.key), density: "spacious", stickyStart: "none", stickyEnd: "none", grouping: "none" };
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

  const panel = active ? <DetailPane title={rowLabel(active)} body={detail(active)} onClose={close} /> : null;

  const tools = isViewsBarOpen ? null : (
    <>
      {phone ? null : (
        <ViewOptions view={view} onChange={changeView} columns={columns} locked={columns.filter((c) => c.locked).map((c) => c.key)} defaults={defaults.columnKeys} groupable={columns.filter((c) => c.group)} isCompact={isCompact} />
      )}
      <IconButton label="Create saved view" tooltip="Create saved view" variant="ghost" size="sm" icon={<Icon icon={BookmarkPlus} size="sm" />} onClick={() => setForm({ editing: null })} />
    </>
  );

  return (
    <>
      <Toolbar
        search={isViewsBarOpen ? undefined : <SearchInput value={query} onChange={search} placeholder={props.searchLabel} />}
        filters={
          isViewsBarOpen ? (
            <SavedViewsBar views={views} activeId={activeViewId} onApply={applyView} onEdit={(editing) => setForm({ editing })} />
          ) : (
            <FilterMenu facets={facets} value={filters} onChange={filter} />
          )
        }
        view={
          <>
            {tools}
            <ToggleButton label="Saved views" tooltip="Saved views" isIconOnly size="sm" isPressed={isViewsBarOpen} icon={<Icon icon={Bookmark} size="sm" />} onPressedChange={setIsViewsBarOpen} />
          </>
        }
      />
      <Layout
        height="auto"
        padding={0}
        content={
          <LayoutContent padding={0} isScrollable={false}>
            <div className="grid grid-cols-1 gap-3 px-4 pb-4 [&>*]:min-w-0">
              {props.before}
              {selected.length ? (
                <div className="flex min-h-8 flex-wrap items-center gap-3" role="toolbar" aria-label="Selected rows">
                  <span className="text-sm font-medium">{selected.length} selected</span>
                  <Button label="Export CSV" variant="secondary" size="sm" onClick={() => downloadCsv(props.name, toCsv(selected, columns))} />
                  <Button label="Clear selection" variant="ghost" size="sm" onClick={clearSelection} />
                </div>
              ) : null}
              <TableBox>{sorted.length ? <Table<Data> {...tableProps} /> : <div className="p-6">{props.empty}</div>}</TableBox>
              {props.after}
            </div>
          </LayoutContent>
        }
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
    </>
  );
}
