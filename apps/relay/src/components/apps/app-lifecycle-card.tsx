import { Button } from "@foundry/ui/admin/button";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { archiveAppFn, deleteAppFn, type fetchAppStanding, restoreAppFn } from "../../console/apps.fns";
import { confirmAction } from "../lib/run-action";
import { ConfirmDialog } from "../page/confirm-dialog";
import { DangerCard } from "../page/danger-card";
import { SettingsCard } from "../page/settings-card";

type Standing = NonNullable<Awaited<ReturnType<typeof fetchAppStanding>>>;

const listOf = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items[0]);

// Why delete is not offered, in the words a person would use. Empty when it is offered.
export function whyNotDeletable({ history, addresses, mailboxes }: Pick<Standing, "history" | "addresses" | "mailboxes">): string[] {
  const has = [history.messages ? "mail" : "", history.campaigns ? "campaigns" : "", history.members ? "contacts" : ""].filter(Boolean);
  return [
    has.length ? `It can't be deleted because it has ${listOf(has)}.` : "",
    addresses.length ? `Move or remove its addresses first: ${addresses.map((a) => a.email).join(", ")}. Open an address and use Move address.` : "",
    mailboxes ? "Team members' mailboxes live in this app, so it can't be deleted." : "",
  ].filter(Boolean);
}

export function AppLifecycleCard({ appId, appName, standing, canWrite }: { appId: string; appName: string; standing: Standing; canWrite: boolean }) {
  const router = useRouter();
  const navigate = useNavigate();
  const [restoring, setRestoring] = useState(false);
  if (!canWrite) return null;

  if (standing.archivedAt) {
    return (
      <>
        <SettingsCard
          title="Restore app"
          description="This app is archived, so it can't send or receive. Its history stays."
          action={
            <Button variant="outline" onClick={() => setRestoring(true)}>
              Restore app
            </Button>
          }
        />
        <ConfirmDialog
          open={restoring}
          onOpenChange={setRestoring}
          destructive={false}
          title={`Restore ${appName}?`}
          description="It can send and receive again. Its old API keys stay off, so make a new API key to start sending."
          confirmLabel="Restore app"
          onConfirm={() => confirmAction(() => restoreAppFn({ data: { appId } }), "App restored", () => router.invalidate())}
        />
      </>
    );
  }

  if (standing.canDelete) {
    return (
      <DangerCard
        title="Delete app"
        description="Remove this app for good. It has no mail, campaigns, contacts or addresses."
        buttonLabel="Delete app"
        confirmTitle={`Delete ${appName}?`}
        confirmDescription="Its API keys and drafts are removed. This cannot be undone."
        typed={appName}
        onConfirm={() =>
          confirmAction(
            () => deleteAppFn({ data: { appId } }),
            "App deleted",
            async () => {
              await navigate({ to: "/apps" });
              await router.invalidate();
            },
          )
        }
      />
    );
  }

  return (
    <DangerCard
      title="Archive app"
      description={["Stop this app sending and receiving and keep its history.", ...whyNotDeletable(standing)].join(" ")}
      buttonLabel="Archive app"
      confirmTitle={`Archive ${appName}?`}
      confirmDescription="It stops sending and receiving and its API keys stop working. Its history stays. Team members' mailboxes keep working. You can restore it later."
      onConfirm={() => confirmAction(() => archiveAppFn({ data: { appId } }), "App archived", () => router.invalidate())}
    />
  );
}
