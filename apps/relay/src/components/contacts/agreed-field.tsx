import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";

// One channel's yes. Each channel has its own, so agreeing to email never ticks WhatsApp.
export function AgreedField({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <CheckboxInput label={label} value={checked} onChange={onChange} />
  );
}
