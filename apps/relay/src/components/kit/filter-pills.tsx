import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";

export type FilterPill<T extends string = string> = { value: T; label: string; count?: number };

export function FilterPills<T extends string = string>({ label, pills, more = [], value, onChange }: { label: string; pills: FilterPill<T>[]; more?: FilterPill<T>[]; value: T; onChange: (value: T) => void }) {
  const hidden = more.find((p) => p.value === value);
  const choose = (next: T) => next !== value && onChange(next);
  const control = (
    <SegmentedControl label={label} value={value} onChange={(next) => choose(next as T)}>
      {pills.map((p) => (
        <SegmentedControlItem key={p.value} value={p.value} label={p.count ? `${p.label} ${p.count > 99 ? "99+" : p.count}` : p.label} />
      ))}
    </SegmentedControl>
  );
  if (more.length === 0) return control;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {control}
      <DropdownMenu button={{ label: "More views", children: hidden?.label ?? "More", variant: hidden ? "secondary" : "ghost" }} items={more.map((p) => ({ label: p.label, onClick: () => choose(p.value) }))} />
    </div>
  );
}
