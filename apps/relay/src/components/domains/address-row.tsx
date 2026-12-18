import { Entity, EntityContent } from "@foundry/ui/admin/entity";
import { MiddleTruncate } from "@foundry/ui/admin/middle-truncate";
import type { ReactElement } from "react";
import { KIND_LABEL } from "../lib/address-kinds";
import { type RowAction, RowMenu } from "../page/row-menu";

type Address = { email: string; appName: string; kind: string; displayName: string | null; replyTo: string | null };

// The sender name often repeats the app name; say it once.
export function addressNote(a: Address) {
  return [a.appName, KIND_LABEL[a.kind], a.displayName && a.displayName !== a.appName ? a.displayName : null, a.replyTo && `Reply-To ${a.replyTo}`]
    .filter(Boolean)
    .join(" · ");
}

export function AddressRow({ address: a, actions, link }: { address: Address; actions: RowAction[]; link?: ReactElement<{ className?: string }> }) {
  return (
    <Entity link={link} right={<RowMenu label={`${a.email} actions`} actions={actions} />}>
      <EntityContent fill title={<MiddleTruncate value={a.email} tail={12} className="font-mono" />} description={addressNote(a)} />
    </Entity>
  );
}
