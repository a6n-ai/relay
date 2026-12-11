import { Button } from "@foundry/ui/button";
import { toast } from "@foundry/ui/toast";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { moveAddressFn } from "../../console/domains.fns";
import { ADDRESS_IN_USE_LEAD } from "../../shared/errors";
import { ChoiceField } from "../form/choice-field";
import { FixedField } from "../form/fixed-field";
import { errorText } from "../lib/error-text";
import { ConfirmDialog } from "../page/confirm-dialog";
import { SettingsCard } from "../page/settings-card";

type Address = { id: string; email: string; kind: string; appId: string; appName: string };

export const moveConfirmText = (email: string, from: string, to: string) => ({
  title: `Move ${email} to ${to}?`,
  description: `New mail to it goes to ${to}. Past mail stays in ${from}. If it is the default sender for ${from}, that default is cleared.`,
});

// A sender still in use is refused with a message that names the campaigns and automations, so it is shown as sent; every other refusal has its fixed copy.
export function moveErrorText(err: unknown): string {
  return err instanceof Error && err.message.startsWith(ADDRESS_IN_USE_LEAD) ? err.message : errorText(err, "Could not move the address.");
}

export function MoveAddressCard({ address, apps, canWrite }: { address: Address; apps: { id: string; name: string }[]; canWrite: boolean }) {
  const router = useRouter();
  const others = apps.filter((a) => a.id !== address.appId);
  const [to, setTo] = useState(others.length === 1 ? others[0]!.id : "");
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const current = apps.find((a) => a.id === address.appId)?.name ?? address.appName;
  const target = others.find((a) => a.id === to);
  const personal = address.kind === "personal";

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

  if (!canWrite || personal || others.length === 0) {
    return (
      <SettingsCard title="App" description="The app this address belongs to.">
        <FixedField hideLabel label="App" value={current} hint={personal ? "A personal mailbox stays in its app." : undefined} />
      </SettingsCard>
    );
  }

  return (
    <>
      <SettingsCard
        title="App"
        description="The app this address belongs to."
        footer="Moving it changes where new mail goes."
        disabledReason={target ? undefined : "Choose an app to move to."}
        action={
          <Button variant="outline" disabled={!target} onClick={() => setConfirming(true)}>
            Move address
          </Button>
        }
      >
        <FixedField hideLabel label="App" value={current} hint="Where mail to this address goes today." />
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
