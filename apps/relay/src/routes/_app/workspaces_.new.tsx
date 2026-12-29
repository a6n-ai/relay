import { toast } from "../../components/kit/toast";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { ChoiceField } from "../../components/form/choice-field";
import { SlugField } from "../../components/form/slug-field";
import { slugError } from "../../components/form/slugify";
import { NameField, TextField } from "../../components/form/text-field";
import { CreatePage, FormSection } from "../../components/page/create-page";
import { FormActions } from "../../components/form/form-parts";
import { createWorkspaceFn } from "../../console/workspaces.fns";
import { useSubmit } from "../../components/lib/use-submit";

export const Route = createFileRoute("/_app/workspaces_/new")({
  staticData: { allowsNoWorkspace: true },
  component: NewWorkspacePage,
});

// Any signed-in user may start a workspace, so there is no role gate; /_app lets it through with no active workspace.
function NewWorkspacePage() {
  const { shell } = Route.useRouteContext();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [owner, setOwner] = useState<"me" | "other">("me");
  const [email, setEmail] = useState("");
  const mine = shell.user.email;
  const ownerEmail = owner === "other" && email.trim().toLowerCase() !== mine.toLowerCase() ? email.trim() : undefined;
  const { pending, error, run } = useSubmit();
  const back = shell.active ? { label: "Settings", to: "/settings" as const } : { label: "Workspaces", to: "/no-workspace" as const };

  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      const { id, inviteFailed } = await createWorkspaceFn({ data: { name, slug, ownerEmail } });
      if (inviteFailed) toast("The invite was not sent", { description: `Invite ${ownerEmail} again from Members.` });
      return id;
    }, "Could not create the workspace.", {
      success: "Workspace created",
      description: name,
      invalidate: false,
      after: (id) => navigate({ to: "/switching", replace: true, state: { switchTo: { id, name, to: "/apps", from: "/apps" } } }),
    });
  }

  return (
    <CreatePage
      crumbs={[back, { label: "New workspace" }]}
      description="A separate space with its own apps and people."
      onSubmit={submit}
      actions={
        <FormActions
          onCancel={() => void navigate({ to: back.to })}
          submitLabel="Create workspace"
          pending={pending}
          pendingLabel="Creating…"
          disabled={!name.trim() || (owner === "other" && !email.trim())}
          disabledReason={name.trim() ? "Enter their email first." : "Enter a name first."}
        />
      }
    >
      <FormSection title="Details" description="Name the team or company that will send mail.">
        <NameField id="workspace-name" autoFocus placeholder="Your company" value={name} onChange={(e) => setName(e.target.value)} />
        <SlugField id="workspace-slug" name={name} value={slug} onChange={setSlug} error={slugError(error)} />
      </FormSection>
      <FormSection title="First member" description="Who owns this workspace. You can give them a mailbox on its own domain later.">
        <ChoiceField
          id="workspace-owner"
          label="Email"
          value={owner}
          onChange={(v) => setOwner(v as "me" | "other")}
          options={[
            { value: "me", label: "Use my email" },
            { value: "other", label: "Use another email" },
          ]}
          hint={owner === "me" ? `You own it and sign in with ${mine}.` : undefined}
        />
        {owner === "other" ? (
          <TextField
            id="workspace-owner-email"
            label="Their email"
            type="email"
            required
            autoFocus
            placeholder="name@company.com"
            hint="They get an invite to join as an owner. You stay an owner too."
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        ) : null}
      </FormSection>
    </CreatePage>
  );
}
