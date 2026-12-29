import { useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { removeAddressFn, type fetchAddresses } from "../../console/domains.fns";
import { confirmAction } from "../lib/run-action";
import { useCan } from "../lib/use-can";
import { ConfirmDialog } from "../page/confirm-dialog";
import { KIND_LABEL } from "../lib/address-kinds";
import { ResourceTable } from "../page/resource-table";
import { RecordFrame, RecordSection } from "../page/record-section";

type Address = NonNullable<Awaited<ReturnType<typeof fetchAddresses>>>[number];

/** Addresses that open their own page and can be removed. */
export function AddressList({
  addresses,
  title,
  description,
  empty,
}: {
  /** Undefined while the page loads. */
  addresses: Address[] | undefined;
  title?: string;
  description?: string;
  empty: ReactNode;
}) {
  const router = useRouter();
  const canWrite = useCan({ sending: ["write"] });
  const canManageMail = useCan({ mailbox: ["manage"] });
  const canOpen = canWrite || canManageMail;
  const [removing, setRemoving] = useState<Address | null>(null);
  const table = (
    <ResourceTable
      columns={[
        { header: "Address", kind: "mono", cell: (a) => a.email },
        { header: "App", cell: (a) => a.appName },
        { header: "Type", cell: (a) => KIND_LABEL[a.kind] },
        { header: "Sender name", secondary: true, cell: (a) => a.displayName ?? "—" },
        { header: "Reply-To", secondary: true, cell: (a) => a.replyTo ?? "—" },
      ]}
      rows={addresses}
      rowKey={(a) => a.id}
      rowLabel={(a) => a.email}
      rowHref={canOpen ? (a) => ({ to: "/domains/addresses/$addressId", params: { addressId: a.id } }) : undefined}
      menu={(a) => [
        { label: "Edit", hidden: !canOpen, to: "/domains/addresses/$addressId", params: { addressId: a.id } },
        { label: "Remove", hidden: !canWrite, destructive: true, onSelect: () => setRemoving(a) },
      ]}
      empty={empty}
    />
  );
  return (
    <>
      {title ? (
        <RecordSection title={title} description={description ?? ""}>
          {table}
        </RecordSection>
      ) : (
        <RecordFrame>{table}</RecordFrame>
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.email ?? "this address"}?`}
        description="Mail to it stops being received, its access grants are deleted, and the app can no longer send from it."
        confirmLabel="Remove address"
        onConfirm={async () => {
          if (removing) await confirmAction(() => removeAddressFn({ data: { id: removing.id } }), "Address removed", () => router.invalidate());
        }}
      />
    </>
  );
}
