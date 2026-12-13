import { Button } from "@foundry/ui/admin/button";
import { toast } from "@foundry/ui/admin/toast";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { moveAddressFn } from "../../console/domains.fns";
import { ChoiceField } from "../form/choice-field";
import { errorText } from "../lib/error-text";
import { liveApps } from "../../shared/scope";
import { ConfirmDialog } from "../page/confirm-dialog";
import { SettingsCard } from "../page/settings-card";

type Address = { id: string; email: string; kind: string; appId: string; appName: string };

export const moveConfirmText = (email: string, from: string, to: string) => ({
  title: `Move ${email} to ${to}?`,
  description: `New mail to it goes to ${to}. Past mail stays in ${from}. If it is the default sender for ${from}, that default is cleared.`,
});

// errorText shows a sender still in use as sent (the message names the campaigns and automations); every other refusal has its fixed copy.
export const moveErrorText = (err: unknown): string => errorText(err, "Could not move the address.");

export function MoveAddressCard({ address, apps, canWrite }: { address: Address; apps: { id: string; name: string; archivedAt?: Date | null }[]; canWrite: boolean }) {
  const router = useRouter();
  const others = liveApps(apps).filter((a) => a.id !== address.appId);
  const [to, setTo] = useState(others.length === 1 ? others[0]!.id : "");
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const current = apps.find((a) => a.id === address.appId)?.name ?? address.appName;
  const target = others.find((a) => a.id === to);

  async function move() {
    if (!target) return;
    try {
      const { clearedDefaults } = await moveAddressFn({ data: { id: address.id, toAppId: target.id } });
      const moved = `${address.email} is now in ${target.name}.`;
      toast.success("Address moved", { description: clearedDefaults ? `${moved} It was the default sender for ${current}, so that default is cleared.` : moved });
      setTo("");
      await router.invalidate();
    } catch (err) {
      setError(moveErrorText(err));
    }
  }

  if (!canWrite || address.kind === "personal" || others.length === 0) return null;

  return (
    <>
      <SettingsCard
        title="Move to another app"
        description="The address can then send and receive for that app."
        footer="Moving it changes where new mail goes."
        disabledReason={target ? undefined : "Choose an app to move to."}
        action={
          <Button variant="outline" disabled={!target} onClick={() => setConfirming(true)}>
            Move address
          </Button>
        }
      >
        <ChoiceField
          id="move-address-app"
          label="Move to"
          value={to}
          onChange={setTo}
          options={others.map((a) => ({ value: a.id, label: a.name }))}
          error={error}
          onClearError={() => setError(null)}
        />
      </SettingsCard>
      {target ? <ConfirmDialog open={confirming} onOpenChange={setConfirming} destructive={false} confirmLabel="Move address" onConfirm={move} {...moveConfirmText(address.email, current, target.name)} /> : null}
    </>
  );
}
