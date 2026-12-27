import { Button } from "@foundry/ui/admin/button";
import { Skeleton } from "@foundry/ui/skeleton";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { releaseDomainFn, setDomainProtectedFn } from "../../console/domains.fns";
import { confirmAction, runAction } from "../lib/run-action";
import { DangerCard } from "../page/danger-card";
import { SettingsCard } from "../page/settings-card";
import { DomainDeleteDialog } from "./domain-delete-dialog";

/** `protected` is undefined while the page loads. */
type Domain = { id: string; domain: string; protected: boolean | undefined; releasable: boolean };

export function DomainSettings({ domain: d }: { domain: Domain }) {
  const router = useRouter();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const toList = () => navigate({ to: "/domains", search: { q: undefined, status: undefined } });
  const protect = (on: boolean) =>
    runAction(() => setDomainProtectedFn({ data: { id: d.id, protected: on } }), on ? "Domain protected" : "Domain unprotected", () => router.invalidate());
  return (
    <>
      <SettingsCard
        title="Protection"
        description="A protected domain can't be released, and deleting it shows a warning. Use it for domains that send live mail."
        footer={d.protected === undefined ? <Skeleton className="h-5 w-48" /> : d.protected ? "This domain is protected." : "This domain is not protected."}
        action={
          <Button variant="outline" onClick={() => void protect(!d.protected)}>
            {d.protected ? "Unprotect domain" : "Protect domain"}
          </Button>
        }
      />
      {d.releasable ? (
        <DangerCard
          title="Release domain"
          description="Removes a domain that was never verified, so another workspace can add it."
          buttonLabel="Release domain"
          confirmTitle={`Release ${d.domain}?`}
          confirmDescription="The domain is removed from Relay and from the sending service. If you add it again, the DNS records change and you must update them."
          onConfirm={() => confirmAction(() => releaseDomainFn({ data: { id: d.id } }), "Domain released", toList)}
        />
      ) : null}
      <SettingsCard
        title="Delete domain"
        description="Deletes the domain and its addresses. Mail from this domain stops."
        action={
          <Button variant="destructive" onClick={() => setDeleting(true)}>
            Delete domain
          </Button>
        }
      />
      <DomainDeleteDialog id={d.id} domain={d.domain} open={deleting} onOpenChange={setDeleting} onDeleted={toList} />
    </>
  );
}
