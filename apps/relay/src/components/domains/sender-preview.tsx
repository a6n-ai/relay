/** What people see as the sender once the domain is set up. Decoration beside the form. */
export function SenderPreview({ domain }: { domain: string }) {
  return (
    <div className="hidden min-w-0 flex-col gap-4 self-start rounded-(--ui-radius-card) border p-4 lg:flex" aria-hidden>
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm">Y</span>
        <div className="min-w-0 text-sm">
          <p className="truncate">
            <span className="font-medium">Your name</span> <span className="text-muted-foreground">hello@</span>
            {domain || "example.com"}
          </p>
          <p className="text-muted-foreground">to me</p>
        </div>
      </div>
      <div className="flex flex-col gap-2 border-t pt-4">
        <span className="h-2 w-3/5 rounded-full bg-muted" />
        <span className="h-2 w-4/5 rounded-full bg-muted" />
        <span className="h-2 w-2/3 rounded-full bg-muted" />
      </div>
    </div>
  );
}
