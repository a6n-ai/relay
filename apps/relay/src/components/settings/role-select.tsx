import { ROLE_HINT, ROLE_LABEL, isOrgRole, type OrgRole } from "../../shared/roles";
import { ChoiceField, type ChoiceOption } from "../form/choice-field";

// Owners are offered only to owners, so the picker never shows a role the actor cannot grant.
function roleOptions(canGrantOwner: boolean, custom: string[]): ChoiceOption[] {
  return [
    ...(Object.keys(ROLE_LABEL) as OrgRole[])
      .filter((r) => r !== "owner" || canGrantOwner)
      .map((r) => ({ value: r, label: ROLE_LABEL[r], description: ROLE_HINT[r] })),
    ...custom.map((r) => ({ value: r, label: r, description: "Custom role." })),
  ];
}

export function RoleChoice({
  id,
  value,
  onChange,
  canGrantOwner,
  custom = [],
  autoFocus,
}: {
  id: string;
  value: string;
  onChange: (role: string) => void;
  canGrantOwner: boolean;
  custom?: string[];
  autoFocus?: boolean;
}) {
  return (
    <ChoiceField
      id={id}
      label="Role"
      value={value}
      onChange={onChange}
      options={roleOptions(canGrantOwner, custom)}
      describe={false}
      hint={isOrgRole(value) ? ROLE_HINT[value] : "Custom role."}
      autoFocus={autoFocus}
    />
  );
}
