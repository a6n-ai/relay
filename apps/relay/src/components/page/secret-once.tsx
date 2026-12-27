import { Button } from "@foundry/ui/admin/button";
import { useState } from "react";
import { FormBody, FormActions } from "../form/form-parts";
import { Hint, SectionTitle } from "../form/text";
import { showError } from "@foundry/ui/toast";

export function SecretOnce({ secret, label, onDone }: { secret: string; label: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <FormBody as="div">
      <SectionTitle as="p">{label}</SectionTitle>
      <code className="break-all rounded-md bg-muted p-3 font-mono text-sm">{secret}</code>
      <Hint>Copy this now. It won't be shown again.</Hint>
      <FormActions>
        <Button
          type="button"
          variant="outline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(secret);
              setCopied(true);
            } catch {
              showError("Copy failed. Select the text and copy it.");
            }
          }}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button type="button" onClick={onDone}>Done</Button>
      </FormActions>
    </FormBody>
  );
}
