import { type FormEvent, useState } from "react";
import { createRoleFn, updateRoleFn } from "../../console/roles.fns";
import type { Grants, Statements } from "../../shared/permissions";
import { TextField } from "../form/text-field";
import { FormActions, FormBody, FormError } from "../form/form-parts";
import { useSubmit } from "../lib/use-submit";
import { PermissionGrid } from "./permission-grid";

// New role when `role` is absent; a built-in role opens read-only, a custom one edits its permissions (its name is fixed).
export function RoleForm({
  role,
  grants,
  done,
}: {
  role?: { id: string | null; name: string; builtIn: boolean; statements: Statements };
  grants: Grants;
  done: () => void;
}) {
  const [name, setName] = useState(role?.name ?? "");
  const [statements, setStatements] = useState<Statements>(role?.statements ?? {});
  const { pending, error, run } = useSubmit();
  const readOnly = role?.builtIn === true;
  const empty = Object.keys(statements).length === 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      if (role?.id) await updateRoleFn({ data: { id: role.id, statements } });
      else await createRoleFn({ data: { name, statements } });
    }, "Could not save the role.", { success: role ? "Role updated" : "Role created", description: name, after: done });
  }

  return (
    <FormBody onSubmit={submit}>
      <TextField
        id="role-name"
        label="Name"
        required
        autoFocus={!role}
        disabled={!!role}
        placeholder="support"
        value={name}
        onChange={(e) => setName(e.target.value)}
        hint={role ? undefined : "Lowercase letters, numbers, spaces, - and _."}
      />
      <PermissionGrid id="role-perms" value={statements} onChange={setStatements} grantable={grants} disabled={readOnly} />
      <FormError message={error} />
      {readOnly ? null : (
        <FormActions
          cancel
          submitLabel={role ? "Save role" : "Create role"}
          pending={pending}
          pendingLabel="Saving…"
          disabled={!name.trim() || empty}
          disabledReason="Name the role and tick at least one permission."
        />
      )}
    </FormBody>
  );
}
