import {
  Fieldset,
  FieldsetContent,
  FieldsetFooter,
  FieldsetFooterActions,
  FieldsetFooterStatus,
  FieldsetSubtitle,
  FieldsetTitle,
} from "@foundry/ui/admin/fieldset";
import { Button } from "@foundry/ui/admin/button";
import { type FormEvent, type ReactNode, type RefObject, useId } from "react";
import { UnsavedGuard } from "./unsaved-guard";

// A titled fieldset: the body under a hairline, then a muted footer strip.
export function SettingsCard({
  title,
  description,
  footer,
  disabledReason,
  action,
  children,
}: {
  title: string;
  description?: string;
  footer?: ReactNode; // muted hint, left of the footer strip
  disabledReason?: string; // follows the hint while the action is disabled
  action?: ReactNode; // the footer button, right
  children?: ReactNode;
}) {
  return (
    <Fieldset>
      <FieldsetContent>
        <FieldsetTitle>{title}</FieldsetTitle>
        {description ? <FieldsetSubtitle>{description}</FieldsetSubtitle> : null}
        {children}
      </FieldsetContent>
      {footer || disabledReason || action ? (
        <FieldsetFooter>
          <FieldsetFooterStatus>{footer}{footer && disabledReason ? " " : null}{disabledReason}</FieldsetFooterStatus>
          {action ? <FieldsetFooterActions>{action}</FieldsetFooterActions> : null}
        </FieldsetFooter>
      ) : null}
    </Fieldset>
  );
}

// A settings card with its own Save: the form, the hint, the button label, the reason it is blocked and the unsaved prompt.
// `invalidReason` is why a changed form cannot be saved yet; `bypass` lets a deliberate navigation skip the prompt.
export function SettingsForm({
  title,
  description,
  hint,
  dirty,
  pending,
  saveLabel,
  canWrite = true,
  invalidReason,
  onSubmit,
  bypass,
  extraActions,
  children,
}: {
  title: string;
  description?: string;
  hint?: string;
  dirty: boolean;
  pending: boolean;
  saveLabel: string;
  canWrite?: boolean;
  invalidReason?: string;
  onSubmit: (event: FormEvent) => void;
  bypass?: RefObject<boolean>;
  extraActions?: ReactNode;
  children: ReactNode;
}) {
  const formId = useId();
  const blocked = Boolean(invalidReason) && !pending;
  return (
    <SettingsCard
      title={title}
      description={description}
      footer={dirty ? "Unsaved changes" : hint}
      disabledReason={canWrite && blocked ? invalidReason : undefined}
      action={
        canWrite || extraActions ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {extraActions}
            {canWrite ? (
              <Button type="submit" form={formId} variant="outline" disabled={pending || !dirty || Boolean(invalidReason)}>
                {pending ? "Saving…" : saveLabel}
              </Button>
            ) : null}
          </div>
        ) : undefined
      }
    >
      <form id={formId} onSubmit={onSubmit} className="grid grid-cols-1 gap-3">
        <UnsavedGuard when={dirty} bypass={bypass} />
        {children}
      </form>
    </SettingsCard>
  );
}
