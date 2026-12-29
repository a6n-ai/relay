import { useEffect } from "react";
import { ChoiceField } from "./choice-field";
import { FieldLabel } from "@astryxdesign/core/Field";
import { Hint } from "./text";
import { liveApps } from "../../shared/scope";

type App = { id: string; name: string; archivedAt?: Date | null };

export function needsAppChoice(apps: App[], scopedAppId?: string | null) {
  const live = liveApps(apps);
  return live.length > 1 && !live.some((a) => a.id === scopedAppId);
}

export function AppField({
  apps: all,
  scopedAppId,
  value,
  onChange,
  id = "app",
  autoFocus,
}: {
  apps: App[];
  scopedAppId?: string | null;
  value: string;
  onChange: (appId: string) => void;
  id?: string;
  autoFocus?: boolean;
}) {
  const apps = liveApps(all);
  const scoped = scopedAppId ? apps.find((a) => a.id === scopedAppId) : undefined;
  const fixed = scoped ?? (apps.length === 1 ? apps[0] : undefined);
  const fixedId = fixed?.id;
  useEffect(() => {
    if (fixedId && fixedId !== value) onChange(fixedId);
  }, [fixedId, value]);
  if (fixed) {
    return (
      <div className="grid gap-1.5">
        <FieldLabel label="App" inputID={id} isGroupLabel />
        <Hint className="text-foreground">{fixed.name}</Hint>
      </div>
    );
  }
  return (
    <ChoiceField
      id={id}
      label="App"
      value={value}
      onChange={onChange}
      options={apps.map((a) => ({ value: a.id, label: a.name }))}
      autoFocus={autoFocus}
    />
  );
}
