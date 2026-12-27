import { Checkbox } from "@foundry/ui/checkbox";
import { Label } from "@foundry/ui/label";

// One channel's yes. Each channel has its own, so agreeing to email never ticks WhatsApp.
export function AgreedField({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <Label className="font-normal">
      <Checkbox checked={checked} onCheckedChange={(on) => onChange(on === true)} />
      {label}
    </Label>
  );
}
