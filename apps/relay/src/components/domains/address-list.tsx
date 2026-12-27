import { Link, useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { removeAddressFn, type fetchAddresses } from "../../console/domains.fns";
import { confirmAction } from "../lib/run-action";
import { useCan } from "../lib/use-can";
import { ConfirmDialog } from "../page/confirm-dialog";
import { EntitySection } from "../page/entity-section";
import { AddressRow } from "./address-row";

type Address = NonNullable<Awaited<ReturnType<typeof fetchAddresses>>>[number];

/** Addresses that open their own page and can be removed. */
export function AddressList({
  addresses,
  ...section
}: {
  addresses: Address[];
  title?: string;
  description?: string;
  action?: ReactNode;
  empty: ReactNode;
}) {
  const router = useRouter();
  const canWrite = useCan({ sending: ["write"] });
  const canManageMail = useCan({ mailbox: ["manage"] });
  const canOpen = canWrite || canManageMail;
  const [removing, setRemoving] = useState<Address | null>(null);
  return (
    <>
      <EntitySection {...section}>
        {addresses.map((a) => (
          <AddressRow
            key={a.id}
            address={a}
            link={canOpen ? <Link to="/domains/addresses/$addressId" params={{ addressId: a.id }} aria-label={`Open ${a.email}`} /> : undefined}
            actions={[
              { label: "Edit", hidden: !canOpen, to: "/domains/addresses/$addressId", params: { addressId: a.id } },
              { label: "Remove", hidden: !canWrite, destructive: true, onSelect: () => setRemoving(a) },
            ]}
          />
        ))}
      </EntitySection>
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
