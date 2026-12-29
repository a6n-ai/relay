import { Card } from "@astryxdesign/core/Card";
import type { ReactNode } from "react";

// Cell padding of a boxed table: text stands 16px in from the border, as in Astryx's table example.
const EDGES = "[&_tr>*:first-child]:pl-4! [&_tr>*:first-child]:pr-0! [&_tr>*:first-child]:w-12! [&_tr>*:first-child]:min-w-12! [&_tr>*:last-child]:pr-4!";
// One height for every row, and one line in every cell.
const ROWS = "[&_td]:h-12 [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap";

// The bordered box every list table sits in.
export function TableBox({ children }: { children: ReactNode }) {
  return (
    <Card padding={0} className={`overflow-hidden ${EDGES} ${ROWS}`}>
      {children}
    </Card>
  );
}
