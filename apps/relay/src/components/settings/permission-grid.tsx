import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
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
              return (
                <span key={action} className="inline-flex whitespace-nowrap" title={held ? undefined : "You don't have this permission"}>
                  <CheckboxInput
                    label={actionLabel}
                    value={value[resource]?.includes(action) ?? false}
                    isDisabled={disabled || !held}
                    onChange={(on) => onChange?.(toggle(value, resource, action, on))}
                  />
                </span>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
