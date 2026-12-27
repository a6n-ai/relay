import { Badge } from "@foundry/ui/admin/badge";
import { Button } from "@foundry/ui/admin/button";
import { Entity, EntityContent, EntityList } from "@foundry/ui/admin/entity";
import { Link } from "@tanstack/react-router";
import { PAGE_LABEL, type PageKind, type PageStatus, type PageSummary } from "../../shared/pages";

const STATUS: Record<PageStatus, string> = { default: "Default", draft: "Draft", live: "Live" };
const ABOUT: Record<PageKind, string> = {
  unsubscribe: "Opens from the unsubscribe link in an email",
  success: "Shown after someone unsubscribes or saves their choices",
};

export const PageStatusBadge = ({ status }: { status: PageStatus }) => <Badge variant={status === "live" ? "secondary" : "outline"}>{STATUS[status]}</Badge>;

export function PageList({ appId, pages, canWrite }: { appId: string; pages: PageSummary[]; canWrite: boolean }) {
  return (
    <EntityList>
      {pages.map(({ kind, status }) => (
        <Entity
          key={kind}
          right={
            <>
              <PageStatusBadge status={status} />
              <Button variant="outline" render={<Link to="/apps/$appId/pages/$kind" params={{ appId, kind }} />}>
                {canWrite ? "Edit page" : "View page"}
              </Button>
            </>
          }
        >
          <EntityContent title={PAGE_LABEL[kind]} description={ABOUT[kind]} />
        </Entity>
      ))}
    </EntityList>
  );
}
