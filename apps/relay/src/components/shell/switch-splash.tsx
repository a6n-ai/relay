import { Avatar } from "@astryxdesign/core/Avatar";
import { Spinner } from "@astryxdesign/core/Spinner";

export function SwitchSplash({ name }: { name: string }) {
  return (
    <main role="status" aria-live="polite" className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-background p-6">
      <div aria-hidden>
        <Avatar name={name} size="lg" />
      </div>
      <div className="flex max-w-full flex-col items-center gap-2 text-center">
        <p className="max-w-full truncate text-base font-medium">{name}</p>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Spinner size="sm" aria-hidden />
          Switching workspace
        </p>
      </div>
    </main>
  );
}
