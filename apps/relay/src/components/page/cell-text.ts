import { isValidElement, type ReactNode } from "react";

type Carrier = { children?: ReactNode; text?: ReactNode; value?: ReactNode; label?: ReactNode; status?: ReactNode; checked?: boolean };

// What a cell says, as plain text, for sorting, grouping and export: a badge or a status reads as its words.
export function cellText(node: ReactNode): string {
  if (typeof node === "string") return node === "—" ? "" : node;
  if (typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(cellText).join("");
  if (!isValidElement(node)) return "";
  const p = node.props as Carrier;
  if (typeof p.checked === "boolean") return p.checked ? "Yes" : "No";
  if (typeof p.status === "string") return p.status.charAt(0).toUpperCase() + p.status.slice(1);
  return cellText(p.children ?? p.text ?? p.value ?? p.label);
}
