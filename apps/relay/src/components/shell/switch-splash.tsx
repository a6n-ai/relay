import { Avatar, AvatarFallback } from "@foundry/ui/avatar";
import { Spinner } from "@astryxdesign/core/Spinner";
import { initials } from "@foundry/ui/initials";

export function SwitchSplash({ name }: { name: string }) {
  return (
    <main role="status" aria-live="polite" className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-background p-6">
      <Avatar className="size-14 rounded-md after:rounded-md" aria-hidden>
        <AvatarFallback className="rounded-md bg-primary text-lg font-medium text-primary-foreground">{initials(name)}</AvatarFallback>
      </Avatar>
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
