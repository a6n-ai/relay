import { Description, DescriptionList } from "@foundry/ui/admin/description";
import { TextWithCopyButton } from "@foundry/ui/admin/text-with-copy-button";
import { createFileRoute, Link } from "@tanstack/react-router";
import { FormPanel } from "../../components/form/form-parts";
import { AccessSection } from "../../components/page/access-section";
import { PageDenied } from "../../components/page/page-denied";
import { ListSkeleton } from "../../components/page/page-skeleton";
import { StatusBadge } from "../../components/page/status-badge";
import { type Crumb, PageHeader } from "../../components/shell/page-header";
import { addNumberGrantFn, fetchNumberAccess, removeNumberGrantFn } from "../../console/whatsapp.fns";

const DESCRIPTION = "Who can read and answer messages to this number.";
const crumbs = (label: string): Crumb[] => [{ label: "WhatsApp numbers", to: "/whatsapp/numbers" }, { label }];

export const Route = createFileRoute("/_app/whatsapp_/numbers_/$numberId")({
  loader: ({ params }) => fetchNumberAccess({ data: { numberId: params.numberId } }),
  pendingComponent: () => <ListSkeleton description={DESCRIPTION} crumbs={crumbs("Number")} columns={2} />,
  component: NumberPage,
});

function NumberPage() {
  const data = Route.useLoaderData();
  if (data === null) return <PageDenied crumbs={crumbs("Number")} />;
  if ("missing" in data) return <PageDenied crumbs={crumbs("Number")} reason="not-found" />;
  const { number, access } = data;
  return (
    <>
      <PageHeader crumbs={crumbs(number.phone)} description={DESCRIPTION} />
      <FormPanel>
        <DescriptionList columns={2}>
          <Description title="Number" content={<TextWithCopyButton textToCopy={number.phone} textLabel="number" className="font-mono" />} />
          <Description title="Status" content={<StatusBadge status={number.status} />} />
          <Description title="App" content={number.appName || "—"} />
          <Description
            title="WhatsApp account"
            content={
              <Link to="/whatsapp/numbers/accounts/$accountId" params={{ accountId: number.accountId }} className="underline underline-offset-4">
                {number.accountName || "Open account"}
              </Link>
            }
          />
        </DescriptionList>
        <AccessSection
          access={access}
          canManage
          description="Owners and admins can use every number. Share this one with a member or team."
          emptyDescription="Share this number with a member or team."
          removeNote={(label) => `${label} can no longer read or answer messages to ${number.phone}.`}
          onAdd={(grantee) => addNumberGrantFn({ data: { numberId: number.id, ...grantee } })}
          onRemove={(id) => removeNumberGrantFn({ data: { id } })}
        />
      </FormPanel>
    </>
  );
}
