import type { ReactNode } from "react";

export function RecordSection({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <RecordFrame>{children}</RecordFrame>
    </section>
  );
}

/** Inside this slot the table drops its own margins and frame. */
export function RecordFrame({ children }: { children: ReactNode }) {
  return (
    <div data-slot="card-content" className="overflow-hidden rounded-(--ui-radius-card) border">
      {children}
    </div>
  );
}
