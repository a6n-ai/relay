import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { CreateDialog } from "@foundry/ui/admin/create-dialog";
import { Description, DescriptionList } from "@foundry/ui/admin/description";
import { TextWithCopyButton } from "@foundry/ui/admin/text-with-copy-button";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { FormActions, FormBody, FormPanel } from "../../components/form/form-parts";
import { Hint, SectionTitle } from "../../components/form/text";
import { TextField } from "../../components/form/text-field";
import { formatDate } from "../../components/lib/format-date";
import { useSubmit } from "../../components/lib/use-submit";
import { DangerCard } from "../../components/page/danger-card";
import { PageDenied } from "../../components/page/page-denied";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { StatusBadge } from "../../components/page/status-badge";
import { type Crumb, PageHeader } from "../../components/shell/page-header";
import { showNotAdded } from "../../components/whatsapp/not-added";
import { disconnectAccountFn, fetchWhatsAppAccount, replaceTokenFn } from "../../console/whatsapp.fns";

const DESCRIPTION = "How Relay reaches this WhatsApp account.";
const crumbs = (label: string): Crumb[] => [{ label: "WhatsApp numbers", to: "/whatsapp/numbers" }, { label }];

export const Route = createFileRoute("/_app/whatsapp_/numbers_/accounts_/$accountId")({
  loader: ({ params }) => fetchWhatsAppAccount({ data: { accountId: params.accountId } }),
  pendingComponent: () => <ListSkeleton description={DESCRIPTION} crumbs={crumbs("Account")} columns={2} />,
  component: AccountPage,
});

function AccountPage() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const [replacing, setReplacing] = useState(false);
  if (data === null) return <PageDenied crumbs={crumbs("Account")} />;
  if ("missing" in data) return <PageDenied crumbs={crumbs("Account")} reason="not-found" />;
  const { id: accountId, webhook } = data;
  const name = data.name || data.wabaId;
  const connected = data.status === "connected";

  async function disconnect() {
    await disconnectAccountFn({ data: { accountId } });
    toast.success("WhatsApp account disconnected", { description: name });
    await router.invalidate();
  }

  return (
    <>
      <PageHeader crumbs={crumbs(name)} description={DESCRIPTION} />
      <FormPanel>
        <DescriptionList columns={2}>
          <Description title="WhatsApp account ID" content={<TextWithCopyButton textToCopy={data.wabaId} textLabel="account ID" className="font-mono" />} />
          <Description title="Status" content={<StatusBadge status={connected ? "active" : "disconnected"} />} />
          <Description title="Connected through" content={webhook ? "Your own Meta app" : "Relay's Meta app"} />
          <Description title="Access ends" content={!connected ? "—" : data.tokenExpiresAt ? formatDate(data.tokenExpiresAt) : "No end date"} />
          <Description
            title="Payment"
            content={
              <a
                href="https://business.facebook.com/latest/billing_hub/payment_methods/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-4"
              >
                Set up at Meta
              </a>
            }
          />
          <Description
            title="Numbers"
            content={
              <span className="flex flex-wrap gap-x-3">
                {data.numbers.map((n) => (
                  <Link key={n.id} to="/whatsapp/numbers/$numberId" params={{ numberId: n.id }} className="underline underline-offset-4">
                    {n.phone}
                  </Link>
                ))}
              </span>
            }
          />
        </DescriptionList>
        {webhook ? (
          <section className="grid gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <SectionTitle>Receive messages</SectionTitle>
              <Badge variant={webhook.verifiedAt ? "success" : "warning"}>{webhook.verifiedAt ? "Confirmed by Meta" : "Waiting for Meta"}</Badge>
            </div>
            <Hint>
              In your Meta app, open WhatsApp, Configuration. Paste both values, choose Verify and save, then subscribe to these fields: messages,
              message_template_status_update, message_template_components_update and template_category_update. Your Meta app must be Live for customers' messages to arrive.
            </Hint>
            <DescriptionList columns={1}>
              <Description title="Callback URL" content={<TextWithCopyButton textToCopy={webhook.url} textLabel="callback URL" className="font-mono" />} />
              <Description title="Verify token" content={<TextWithCopyButton textToCopy={webhook.verifyToken} textLabel="verify token" className="font-mono" />} />
            </DescriptionList>
          </section>
        ) : null}
        <div>
          {webhook ? (
            <Button variant="outline" onClick={() => setReplacing(true)}>
              {connected ? "Replace token" : "Connect again"}
            </Button>
          ) : connected ? null : (
            <Button variant="outline" render={<Link to="/whatsapp/numbers/connect" />}>
              Connect again
            </Button>
          )}
        </div>
        {connected ? (
          <DangerCard
            title="Disconnect this account"
            description="Its numbers stop sending and new messages can no longer be answered. Conversations stay, and you can connect it again."
            buttonLabel="Disconnect account"
            confirmTitle={`Disconnect ${name}?`}
            typed={name}
            onConfirm={disconnect}
          />
        ) : null}
      </FormPanel>
      <CreateDialog title={connected ? "Replace token" : "Connect again"} open={replacing} onOpenChange={setReplacing}>
        {(done) => <TokenForm accountId={data.id} done={done} />}
      </CreateDialog>
    </>
  );
}

function TokenForm({ accountId, done }: { accountId: string; done: () => void }) {
  const [token, setToken] = useState("");
  const { pending, run } = useSubmit();
  const typed = token.trim();
  async function submit(event: FormEvent) {
    event.preventDefault();
    await run(() => replaceTokenFn({ data: { accountId, accessToken: typed } }), "Could not save this token.", {
      success: "Token saved",
      after: (connected) => {
        showNotAdded(connected);
        done();
      },
    });
  }
  return (
    <FormBody onSubmit={submit}>
      <TextField
        id="whatsapp-new-token"
        label="Access token"
        hint="A system user token from the same Meta app. Numbers you added at Meta since then are added too."
        type="password"
        autoComplete="off"
        autoFocus
        value={token}
        onChange={(e) => setToken(e.target.value)}
      />
      <FormActions cancel submitLabel="Save token" pending={pending} pendingLabel="Checking…" disabled={typed.length < 20} disabledReason="Paste the token first." />
    </FormBody>
  );
}
