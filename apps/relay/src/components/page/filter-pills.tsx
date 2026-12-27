import { Button } from "@foundry/ui/admin/button";
import { cn } from "@foundry/ui/cn";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@foundry/ui/dropdown-menu";
import { ToggleGroup, ToggleGroupItem } from "@foundry/ui/toggle-group";
import Check from "lucide-react/icons/check";
import ChevronDown from "lucide-react/icons/chevron-down";

export type FilterPill<T extends string> = { value: T; label: string; count?: number };

const pill = "h-8 rounded-(--ui-radius-badge) px-3 text-sm font-normal text-muted-foreground";
const chosen = "bg-accent font-medium text-foreground";

// Views of one list, as in Vercel's filters: pills narrow what is listed, while underlined tabs change the section.
export function FilterPills<T extends string>({
  label,
  pills,
  more = [],
  value,
  onChange,
}: {
  label: string;
  pills: FilterPill<T>[];
  // Rarer views, behind the arrow. A chosen one is named on it.
  more?: FilterPill<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  const picked = more.find((p) => p.value === value);
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <ToggleGroup type="single" variant="outline" spacing={1.5} aria-label={label} value={picked ? "" : value} onValueChange={(next) => next && onChange(next as T)}>
        {pills.map((p) => (
          <ToggleGroupItem key={p.value} value={p.value} className={cn(pill, p.value === value && chosen)}>
            {p.label}
            {p.count ? <span className="text-xs tabular-nums">{p.count > 99 ? "99+" : p.count}</span> : null}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {more.length > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                aria-label={picked ? `${picked.label}, more views` : "More views"}
                className={cn(pill, picked ? chosen : "px-2")}
                suffix={<ChevronDown className="size-4" aria-hidden />}
              />
            }
          >
            {picked?.label}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-40">
            {more.map((p) => (
              <DropdownMenuItem key={p.value} onClick={() => onChange(p.value)}>
                {p.label}
                {p.value === value ? <Check className="ml-auto" aria-hidden /> : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}
