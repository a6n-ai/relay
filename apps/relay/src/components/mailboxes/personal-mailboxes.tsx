import { Avatar } from "@foundry/ui/admin/avatar";
import { Badge } from "@foundry/ui/admin/badge";
import { CreateDialog } from "@foundry/ui/admin/create-dialog";
import { Entity, EntityContent } from "@foundry/ui/admin/entity";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { closePersonalMailboxFn, removePersonalMailboxFn, renamePersonalMailboxFn, reopenPersonalMailboxFn } from "../../console/domains.fns";
import { RenameForm } from "../form/rename-form";
import { formatWhen } from "../lib/format-date";
import { confirmAction, runAction } from "../lib/run-action";
import { ConfirmDialog } from "../page/confirm-dialog";
import { EntitySection } from "../page/entity-section";
import { type RowAction, RowMenu } from "../page/row-menu";
import { NAME_MAX } from "../../shared/limits";

export type PersonalMailbox = {
  id: string;
  ownerUserId: string | null;
  email: string;
  displayName: string;
  ownerName: string;
  recoveryEmail: string | null;
  closed: boolean;
  createdAt: number;
  canRead: boolean;
  removable: boolean;
};

type Target = { id: string; email: string; name: string };

// Rename, close, reopen and remove for a member's own mailbox, with the dialogs they open. Shared by the app page and the Members table.
export function usePersonalMailboxActions() {
  const router = useRouter();
  const [closing, setClosing] = useState<Target | null>(null);
  const [renaming, setRenaming] = useState<Target | null>(null);
  const [removing, setRemoving] = useState<Target | null>(null);
  const refresh = () => router.invalidate();
  const confirm = (action: () => Promise<unknown>, success: string) => confirmAction(action, success, refresh);
  const target = (m: PersonalMailbox): Target => ({ id: m.id, email: m.email, name: m.displayName });
  const actions = (m: PersonalMailbox): RowAction[] => [
    { label: "Open mail", hidden: !m.canRead, to: "/mail", search: { addressId: m.id } },
    { label: "Rename mailbox", onSelect: () => setRenaming(target(m)) },
    { label: "Close mailbox", hidden: m.closed, destructive: true, onSelect: () => setClosing(target(m)) },
    {
      label: "Reopen mailbox",
      hidden: !m.closed,
      onSelect: () => void runAction(() => reopenPersonalMailboxFn({ data: { id: m.id } }), "Mailbox reopened", refresh, "Could not reopen the mailbox"),
    },
    { label: "Remove mailbox", hidden: !m.removable, destructive: true, onSelect: () => setRemoving(target(m)) },
  ];
  const dialogs = (
    <>
      <CreateDialog title="Rename mailbox" open={renaming !== null} onOpenChange={(o) => !o && setRenaming(null)}>
        {(done) =>
          renaming ? (
            <RenameForm
              key={renaming.id}
              id="mailbox-rename"
              noun="Mailbox"
              maxLength={NAME_MAX}
              initial={renaming.name}
              hint="The name shown on mail sent from this mailbox."
              save={async (name) => {
                await renamePersonalMailboxFn({ data: { id: renaming.id, displayName: name } });
                await refresh();
              }}
              done={done}
            />
          ) : null
        }
      </CreateDialog>
      <ConfirmDialog
        open={closing !== null}
        onOpenChange={(o) => !o && setClosing(null)}
        title={`Close ${closing?.email ?? "this mailbox"}?`}
        description="Mail to it stops being received and its owner can no longer send from it. You can reopen it while the owner is still a member."
        confirmLabel="Close mailbox"
        onConfirm={async () => {
          const id = closing?.id;
          if (id) await confirm(() => closePersonalMailboxFn({ data: { id } }), "Mailbox closed");
        }}
      />
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.email ?? "this mailbox"}?`}
        description="The mailbox is deleted. Its owner stays a member but has no mailbox, and the address can be given out again. Close it instead to keep it."
        confirmLabel="Remove mailbox"
        onConfirm={async () => {
          const id = removing?.id;
          if (id) await confirm(() => removePersonalMailboxFn({ data: { id } }), "Mailbox removed");
        }}
      />
    </>
  );
  return { actions, dialogs };
}

// A member's own mailbox: admins who may manage mailboxes can rename it, close or reopen it, or remove it. Shown on the app it belongs to.
export function PersonalMailboxes({ mailboxes, title = "Personal mailboxes", description }: { mailboxes: PersonalMailbox[]; title?: string; description: string }) {
  const { actions, dialogs } = usePersonalMailboxActions();
  if (mailboxes.length === 0) return null;
  return (
    <>
      <EntitySection title={title} description={description} empty="">
        {mailboxes.map((m) => (
          <Entity
            key={m.id}
            left={<Avatar username={m.ownerName} aria-hidden />}
            right={
              <>
                <Badge variant={m.closed ? "neutral" : "success"}>{m.closed ? "Closed" : "Open"}</Badge>
                <RowMenu label={`${m.email} actions`} actions={actions(m)} />
              </>
            }
          >
            <EntityContent
              fill
              title={m.ownerName}
              description={[m.email, m.recoveryEmail && `Recovery ${m.recoveryEmail}`, `Created ${formatWhen(m.createdAt)}`].filter(Boolean).join(" · ")}
            />
          </Entity>
        ))}
      </EntitySection>
      {dialogs}
    </>
  );
}
