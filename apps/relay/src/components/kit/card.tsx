import { Card as AstryxCard } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Text";
import { type HTMLAttributes, type ReactNode } from "react";

const join = (...c: (string | undefined)[]) => c.filter(Boolean).join(" ");
type Props = HTMLAttributes<HTMLDivElement>;

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <AstryxCard padding={0} className={className} data-slot="card">
      <div className="flex h-full flex-col gap-4 py-4">{children}</div>
    </AstryxCard>
  );
}
export const CardHeader = ({ className, ...props }: Props) => <div className={join("grid gap-1 px-4", className)} {...props} />;
export const CardContent = ({ className, ...props }: Props) => <div data-slot="card-content" className={join("px-4", className)} {...props} />;
export const CardTitle = ({ children, className }: { children: ReactNode; className?: string }) => (
  <Heading level={3} className={className}>
    {children}
  </Heading>
);
