import { Selector } from "@astryxdesign/core/Selector";
import { type Facet, withoutKey } from "@foundry/ui/admin/filters";

type Search = Record<string, unknown>;

// Relay pages with a cursor: a new filter drops it.
export const withoutCursor = ({ cursor: _cursor, ...rest }: Search): Search => rest;

// One dropdown per field. Once set, the closed control reads as the whole clause and can be cleared.
export function FilterMenu<T extends object>({ facets, value, onChange }: { facets: Facet[]; value: T; onChange: (next: T) => void }) {
  const current = value as Search;
  const change = (next: Search) => onChange(withoutCursor(next) as T);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {facets.map((f) => (
        <Selector
          key={f.key}
          label={`${f.label} filter`}
          isLabelHidden
          placeholder={f.label}
          size="sm"
          hasSearch={f.options.length > 8}
          hasClear
          options={f.options}
          value={(current[f.key] as string | undefined) ?? null}
          renderValue={(option) => `${f.label} is ${option.label ?? option.value}`}
          onChange={(v) => change(v ? { ...current, [f.key]: v } : withoutKey(current, f.key))}
        />
      ))}
    </div>
  );
}
