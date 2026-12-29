import { Card } from "@astryxdesign/core/Card";
import { Heading, Text } from "@astryxdesign/core/Text";
import { type ComponentProps, type ReactNode } from "react";

const join = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

export function Fieldset({ type, className, children }: { type?: "error" | "warning"; className?: string; children: ReactNode }) {
  return (
    <Card data-slot="card" padding={0} variant={type === "error" ? "red" : type === "warning" ? "yellow" : undefined} className={className}>
      {children}
    </Card>
  );
}
export const FieldsetContent = ({ className, ...props }: ComponentProps<"fieldset">) => <fieldset className={join("flex min-w-0 flex-col gap-3 p-4", className)} {...props} />;
export const FieldsetTitle = ({ children, className }: { children: ReactNode; className?: string }) => (
  <Heading level={3} className={className}>
    {children}
  </Heading>
);
export const FieldsetSubtitle = ({ children, className }: { children: ReactNode; className?: string }) => (
  <Text as="p" color="secondary" className={className}>
    {children}
  </Text>
);
export const FieldsetFooter = ({ highlight, className, ...props }: ComponentProps<"div"> & { highlight?: boolean }) => (
  <div data-slot="card-footer" className={join("flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3", highlight && "bg-muted", className)} {...props} />
);
export const FieldsetFooterStatus = ({ className, ...props }: ComponentProps<"div">) => <div className={join("min-w-0 text-sm text-muted-foreground", className)} {...props} />;
export const FieldsetFooterActions = ({ className, ...props }: ComponentProps<"div">) => <div className={join("ml-auto flex flex-wrap justify-end gap-2", className)} {...props} />;
