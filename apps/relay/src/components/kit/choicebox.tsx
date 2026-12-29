import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { type ReactNode } from "react";

export function ChoiceboxGroup({ label, showLabel, value, onChange, disabled, children }: { label: string; showLabel?: boolean; value: string; onChange: (value: string) => void; disabled?: boolean; children: ReactNode }) {
  return (
    <RadioList label={label} isLabelHidden={!showLabel} value={value} onChange={onChange} isDisabled={disabled}>
      {children}
    </RadioList>
  );
}

export function ChoiceboxGroupItem({ value, title, description, disabled }: { value: string; title: ReactNode; description?: ReactNode; disabled?: boolean }) {
  return <RadioListItem value={value} label={title} description={description} isDisabled={disabled} />;
}
