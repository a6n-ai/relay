import { Heading, Text } from "@astryxdesign/core/Text";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function PageTitle({ icon: Icon, title, description, badge, actions }: { icon?: LucideIcon; title: string; description?: string; badge?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 pb-1">
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-2">
          {Icon ? <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
          <Heading level={1}>{title}</Heading>
          {badge}
        </div>
        {description ? (
          <Text as="p" type="supporting" color="secondary">
            {description}
          </Text>
        ) : null}
      </div>
      {actions ? (
        <div data-slot="page-actions" className="flex flex-wrap items-center gap-2">
          {actions}
        </div>
      ) : null}
    </div>
  );
}
