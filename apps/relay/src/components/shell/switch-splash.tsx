import { Spinner } from "@foundry/ui/admin/spinner";

// Covers the console while a workspace switch loads, so the old workspace's pages never sit there looking current.
export function SwitchSplash({ name }: { name: string }) {
  return (
    <div role="status" aria-live="polite" className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-background">
      <Spinner size="xl" aria-hidden />
      <p className="text-sm text-muted-foreground">Switching to {name}</p>
    </div>
  );
}
