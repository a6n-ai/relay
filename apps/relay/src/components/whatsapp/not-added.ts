import { showError } from "@foundry/ui/admin/toast";

/** Says which numbers of a connected account Meta would not let Relay use, and why. */
export function showNotAdded({ notAdded }: { notAdded: { phone: string; reason: string | null }[] }): void {
  for (const { phone, reason } of notAdded) showError(`${phone} was not added. ${reason ? `Meta refused: ${reason}` : "Meta did not register it."}`);
}
