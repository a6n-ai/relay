import { EmptyState as AstryxEmptyState } from "@astryxdesign/core/EmptyState";
import type { LucideIcon } from "lucide-react";
import { isValidElement, type ReactElement, type ReactNode } from "react";

// The Astryx empty state behind the props the pages already pass.
export function EmptyState({ icon, title, description, action, children }: { icon: LucideIcon | ReactElement; title: string; description?: ReactNode; action?: ReactNode; children?: ReactNode }) {
  const Icon = isValidElement(icon) ? null : icon;
  return (
    <AstryxEmptyState
      icon={Icon ? <Icon className="size-8" strokeWidth={1.5} aria-hidden="true" /> : (icon as ReactElement)}
      title={title}
      description={description as string | undefined}
      actions={
        action || children ? (
          <>
            {action}
            {children}
          </>
        ) : undefined
      }
    />
  );
}
