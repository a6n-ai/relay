import { builtInStatements, canGrant, type Grants } from "../../shared/permissions";
import { ROLE_HINT, ROLE_LABEL, isOrgRole, type OrgRole } from "../../shared/roles";
import { ChoiceField, type ChoiceOption } from "../form/choice-field";

// The picker offers only roles the actor holds in full; the server refuses the rest.
function roleOptions(grants: Grants, custom: string[]): ChoiceOption[] {
  return [
    ...(Object.keys(ROLE_LABEL) as OrgRole[])
      .filter((r) => canGrant(grants, builtInStatements(r)))
      .map((r) => ({ value: r, label: ROLE_LABEL[r], description: ROLE_HINT[r] })),
    ...custom.map((r) => ({ value: r, label: r, description: "Custom role." })),
  ];
}

export function RoleChoice({
  id,
  value,
  onChange,
  grants,
  custom = [],
  autoFocus,
}: {
  id: string;
  value: string;
  onChange: (role: string) => void;
  grants: Grants;
  custom?: string[];
  autoFocus?: boolean;
}) {
  return (
    <ChoiceField
      id={id}
      label="Role"
      value={value}
      onChange={onChange}
      options={roleOptions(grants, custom)}
      hint={isOrgRole(value) ? ROLE_HINT[value] : "Custom role."}
      autoFocus={autoFocus}
    />
  );
}
