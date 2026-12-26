import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { getShell } from "../console/shell.fns";
import { signInRedirect } from "../components/lib/sign-in-redirect";
import { acceptInviteFn, getInviteFn } from "../console/members.fns";
import { AuthButton, AuthCard, AuthText, AuthTitle } from "../components/auth-card";
import { FormError } from "../components/form/form-parts";
import { ROLE_LABEL, type OrgRole } from "../shared/roles";
import { PASSWORD_MARKER } from "../components/shell/password-dialog";
import { useSignOut } from "../components/shell/sign-out";
import { useSubmit } from "../components/lib/use-submit";

export const Route = createFileRoute("/invite/$id")({
  beforeLoad: async ({ location }) => {
    const shell = await getShell();
    if (!shell) throw signInRedirect(location);
  },
  loader: ({ params }) => getInviteFn({ data: { id: params.id } }),
  component: InvitePage,
});

function InvitePage() {
  const { id } = Route.useParams();
  const invite = Route.useLoaderData();
  const router = useRouter();
  const signOut = useSignOut();
  const { pending, error, run } = useSubmit();

  async function accept() {
    await run(async () => {
      await acceptInviteFn({ data: { id } });
      if (invite?.state === "invite" && invite.mailbox) await router.navigate({ href: `/settings?${PASSWORD_MARKER}=1` });
      else await router.navigate({ to: "/" });
    }, "Could not accept the invite.");
  }

  return (
    <AuthCard>
      {!invite ? (
        <>
          <AuthTitle>This invite was not found.</AuthTitle>
          <AuthButton variant="outline" render={<Link to="/sign-in" search={{ redirect: undefined }} />}>
            Back to sign in
          </AuthButton>
        </>
      ) : invite.state === "other-email" ? (
        <>
          <AuthTitle>This invite is for a different email address.</AuthTitle>
          <AuthButton variant="outline" onClick={signOut}>
            Sign out
          </AuthButton>
        </>
      ) : invite.state === "suspended" ? (
        <AuthTitle>This workspace is suspended, so the invite cannot be accepted.</AuthTitle>
      ) : invite.status !== "pending" ? (
        <AuthTitle>This invite is {invite.status}.</AuthTitle>
      ) : (
        <>
          <AuthTitle>Join {invite.workspaceName}</AuthTitle>
          <AuthText>
            You are invited as {ROLE_LABEL[invite.role as OrgRole] ?? invite.role} for {invite.email}.
            {invite.mailbox ? " This is your new mailbox. After you accept, you can set a password for it." : null}
          </AuthText>
          <AuthButton onClick={accept} disabled={pending}>
            Accept invite
          </AuthButton>
        </>
      )}
      <FormError message={error} />
    </AuthCard>
  );
}
