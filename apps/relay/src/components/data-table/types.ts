import type { TableColumn } from "@astryxdesign/core/Table";
import type { ReactNode } from "react";

export type Row = { id: string };

export type DataColumn<T extends Row> = {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** The cell as plain text, for export. */
  text: (row: T) => string;
  width: NonNullable<TableColumn<Record<string, unknown>>["width"]>;
  align?: "end";
  sortValue?: (row: T) => string | number;
  /** Offers this column under Grouping; returns the section a row belongs to. */
  group?: (row: T) => string;
  /** Kept on a phone. */
  phone?: boolean;
  /** Names every row, so it cannot be removed. */
  locked?: boolean;
};

export type Density = "compact" | "balanced" | "spacious";
export type StickyEdge = "none" | "one" | "two";

export type ViewState = {
  columnKeys: string[];
  density: Density;
  stickyStart: StickyEdge;
  stickyEnd: StickyEdge;
  /** A column key, or "none". */
  grouping: string;
};

export type Filters = Record<string, string | undefined>;

export type SavedView = { id: string; name: string; view: ViewState; filters: Filters; query: string };

export type RowAction<T> = { label: string; onClick: (row: T) => void; hidden?: (row: T) => boolean };
