import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@foundry/ui/dialog";
import { type FormEvent, useState } from "react";
import { setMemberAccessFn } from "../../console/members.fns";
import type { Grants, Statements } from "../../shared/permissions";
import { FormActions, FormBody, FormError } from "../form/form-parts";
import { useSubmit } from "../lib/use-submit";
import { PermissionGrid } from "./permission-grid";
import { RoleChoice } from "./role-select";

// Opened from a row menu, so the parent owns open state.
export function EditAccessDialog({
  member,
  customRoles,
  canGrantOwner,
  grants,
  onOpenChange,
}: {
  member: { id: string; name: string; role: string; extras: Statements };
  customRoles: string[];
  canGrantOwner: boolean;
  grants: Grants;
  onOpenChange: (open: boolean) => void;
}) {
  const [role, setRole] = useState(member.role);
  const [extras, setExtras] = useState<Statements>(member.extras);
  const { pending, error, run } = useSubmit();
  const dirty = role !== member.role || JSON.stringify(extras) !== JSON.stringify(member.extras);

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      await setMemberAccessFn({ data: { memberId: member.id, role, extras } });
    }, "Could not save access.", { success: "Access updated", description: member.name, after: () => onOpenChange(false) });
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit access for {member.name}</DialogTitle>
        </DialogHeader>
        <FormBody onSubmit={submit}>
          <RoleChoice id="access-role" value={role} onChange={setRole} canGrantOwner={canGrantOwner} custom={customRoles} autoFocus />
          <div className="grid gap-2">
            <span className="text-sm font-medium">Extra permissions</span>
            <p className="text-sm text-muted-foreground">Added on top of their role, for this member only.</p>
            <div className="max-h-[45dvh] overflow-y-auto rounded-md">
              <PermissionGrid id="access-extras" value={extras} onChange={setExtras} grantable={grants} />
            </div>
          </div>
          <FormError message={error} />
          <FormActions cancel submitLabel="Save access" pending={pending} pendingLabel="Saving…" disabled={!dirty} disabledReason="Change the role or a permission to save." />
        </FormBody>
      </DialogContent>
    </Dialog>
  );
}
