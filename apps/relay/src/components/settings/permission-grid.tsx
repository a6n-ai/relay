import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Label } from "@foundry/ui/label";
import { canGrant, type Grants, PERMISSION_GRID, type Statements } from "../../shared/permissions";

const toggle = (value: Statements, resource: string, action: string, on: boolean): Statements => {
  const next = new Set(value[resource] ?? []);
  if (on) next.add(action);
  else next.delete(action);
  const { [resource]: _, ...rest } = value;
  return next.size > 0 ? { ...rest, [resource]: [...next] } : rest;
};

// One row per resource. An action the actor does not hold is shown but cannot be ticked: nobody grants more than they have.
export function PermissionGrid({
  id,
  value,
  onChange,
  grantable,
  disabled,
}: {
  id: string;
  value: Statements;
  onChange?: (value: Statements) => void;
  grantable: Grants;
  disabled?: boolean;
}) {
  return (
    <div className="divide-y rounded-md border" role="group" aria-label="Permissions">
      {PERMISSION_GRID.map(({ resource, label, actions }) => (
        <div key={resource} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2">
          <span className="w-full shrink-0 text-sm font-medium sm:w-28">{label}</span>
          <div className="flex min-w-0 flex-1 flex-wrap gap-x-5 gap-y-2">
            {actions.map(({ action, label: actionLabel }) => {
              const held = canGrant(grantable, { [resource]: [action] });
              const checkId = `${id}-${resource}-${action}`;
              return (
                <Label key={action} htmlFor={checkId} className="inline-flex items-center gap-2 whitespace-nowrap font-normal" title={held ? undefined : "You don't have this permission"}>
                  <Checkbox
                    id={checkId}
                    checked={value[resource]?.includes(action) ?? false}
                    disabled={disabled || !held}
                    onCheckedChange={(on) => onChange?.(toggle(value, resource, action, on === true))}
                  />
                  {actionLabel}
                </Label>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
