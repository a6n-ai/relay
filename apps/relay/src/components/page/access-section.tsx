import { Button } from "@foundry/ui/admin/button";
import { CreateDialog } from "@foundry/ui/admin/create-dialog";
import { EmptyState } from "@foundry/ui/admin/empty-state";
import { Entity, EntityContent } from "@foundry/ui/admin/entity";
import { useRouter } from "@tanstack/react-router";
import { UsersIcon } from "lucide-react";
import { type FormEvent, useState } from "react";
import type { AccessView } from "../../shared/views";
import { ChoiceField } from "../form/choice-field";
import { EmptyChoice } from "../form/empty-choice";
import { useFieldErrors } from "../form/field";
import { FormActions, FormBody } from "../form/form-parts";
import { confirmAction } from "../lib/run-action";
import { useSubmit } from "../lib/use-submit";
import { ConfirmDialog } from "./confirm-dialog";
import { EntitySection } from "./entity-section";
import { RowMenu } from "./row-menu";

type Grantee = { memberId?: string; teamId?: string };

/** Who an address or a number is shared with, and adding or removing a member or team. */
export function AccessSection({
  access,
  canManage,
  description,
  emptyDescription,
  removeNote,
  onAdd,
  onRemove,
}: {
  access: AccessView;
  canManage: boolean;
  description: string;
  emptyDescription: string;
  removeNote: (label: string) => string;
  onAdd: (grantee: Grantee) => Promise<unknown>;
  onRemove: (grantId: string) => Promise<unknown>;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; label: string } | null>(null);
  const granted = new Set(access.grants.map((g) => `${g.kind}:${g.targetId}`));
  const options = [
    ...access.teams.map((t) => ({ value: `team:${t.id}`, label: t.label, badge: "Team" })),
    ...access.members.map((m) => ({ value: `member:${m.id}`, label: m.label })),
  ].filter((o) => !granted.has(o.value));

  return (
    <>
      <EntitySection
        title="Access"
        description={description}
        action={canManage ? <Button variant="outline" onClick={() => setAdding(true)}>Add access</Button> : null}
        empty={<EmptyState icon={UsersIcon} title="No one has been given access" description={emptyDescription} />}
      >
        {access.grants.map((g) => (
          <Entity
            key={g.id}
            right={
              canManage ? (
                <RowMenu
                  label={`${g.label} actions`}
                  actions={[{ label: "Remove access", destructive: true, onSelect: () => setRemoving({ id: g.id, label: g.label }) }]}
                />
              ) : undefined
            }
          >
            <EntityContent fill title={g.label} description={g.kind === "team" ? "Team" : "Member"} />
          </Entity>
        ))}
      </EntitySection>
      <CreateDialog title="Add access" open={adding} onOpenChange={setAdding}>
        {(done) => <NewGrantForm options={options} onAdd={onAdd} done={done} />}
      </CreateDialog>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove access for ${removing?.label ?? "this person or team"}?`}
        description={removeNote(removing?.label ?? "They")}
        confirmLabel="Remove access"
        onConfirm={async () => {
          if (removing) await confirmAction(() => onRemove(removing.id), "Access removed", () => router.invalidate());
        }}
      />
    </>
  );
}

function NewGrantForm({
  options,
  onAdd,
  done,
}: {
  options: { value: string; label: string; badge?: string }[];
  onAdd: (grantee: Grantee) => Promise<unknown>;
  done: () => void;
}) {
  const [choice, setChoice] = useState(options.length === 1 ? options[0]!.value : "");
  const fe = useFieldErrors<"who">();
  const { pending, run } = useSubmit();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!choice) {
      fe.set({ who: "Choose a person or team." });
      return;
    }
    const [kind, targetId] = choice.split(":");
    await run(async () => {
      await onAdd(kind === "team" ? { teamId: targetId } : { memberId: targetId });
    }, "Could not add access.", { success: "Access added", after: done });
  }

  if (options.length === 0) {
    return (
      <EmptyChoice
        id="grant-who"
        label="Member or team"
        message="Everyone who can be given access already has it."
        link={{ to: "/settings/members", search: { new: 1 } }}
        linkLabel="Invite a member"
        onNavigate={done}
      />
    );
  }

  return (
    <FormBody onSubmit={submit}>
      <ChoiceField id="grant-who" label="Member or team" value={choice} onChange={setChoice} options={options} people autoFocus error={fe.errors.who} onClearError={() => fe.clear("who")} />
      <FormActions cancel submitLabel="Add access" pending={pending} pendingLabel="Adding access…" />
    </FormBody>
  );
}
