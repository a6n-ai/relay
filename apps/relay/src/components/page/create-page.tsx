import { Fieldset, FieldsetContent, FieldsetFooter, FieldsetSubtitle, FieldsetTitle } from "@foundry/ui/admin/fieldset";
import type { FormEvent, ReactNode } from "react";
import { type Crumb, PageHeader } from "../shell/page-header";

// A create flow on its own page: back link and title from the header, one fieldset with a block per section, the actions in its footer.
export function CreatePage({
  crumbs,
  description,
  onSubmit,
  actions,
  children,
}: {
  crumbs: Crumb[];
  description: string;
  onSubmit: (event: FormEvent) => void;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <PageHeader crumbs={crumbs} description={description} />
      <div className="px-4 pt-2 pb-8">
        <form onSubmit={onSubmit} className="max-w-[40rem]">
          <Fieldset>
            {children}
            <FieldsetFooter>
              <div className="grid w-full gap-2">{actions}</div>
            </FieldsetFooter>
          </Fieldset>
        </form>
      </div>
    </>
  );
}

export function FormSection({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <FieldsetContent>
      <FieldsetTitle>{title}</FieldsetTitle>
      {description ? <FieldsetSubtitle>{description}</FieldsetSubtitle> : null}
      <div className="grid gap-4">{children}</div>
    </FieldsetContent>
  );
}
