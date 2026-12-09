"use client";

import { useState } from "react";
import { useRouter } from "@foundry/ui/navigation";
import { toast } from "@foundry/ui/toast";
import { RefreshCwIcon } from "lucide-react";
import { apiAction, apiFetch } from "@foundry/ui/api-fetch";
import { Button } from "@foundry/ui/button";

export function ContactListResyncButton({ publicId }: { publicId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function resync() {
    setBusy(true);
    const res = await apiAction(
      apiFetch<{ imported: number }>(`/api/notifications/contact-lists/${publicId}/resync`, { method: "POST" }),
    );
    setBusy(false);
    if (!res) return;
    toast.success(res.data.imported > 0 ? `Added ${res.data.imported} new customers` : "No new customers to add");
    router.refresh();
  }

  return (
    <Button variant="ghost" size="sm" onClick={resync} disabled={busy}>
      <RefreshCwIcon className={busy ? "size-3.5 animate-spin" : "size-3.5"} />
      Resync
    </Button>
  );
}
