import { Button } from "@astryxdesign/core/Button";
import Check from "lucide-react/icons/check";
import Copy from "lucide-react/icons/copy";
import { type ReactNode, useState } from "react";
import { toast } from "./toast";

export function TextWithCopyButton({ textToCopy, textLabel, successMessage = "Copied", ellipsis, children, className }: { textToCopy: string; textLabel: string; successMessage?: string; ellipsis?: boolean; children?: ReactNode; className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(textToCopy);
    } catch {
      return toast.error("Could not copy. Select the text and copy it yourself.");
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
    toast.success(successMessage);
  };
  return (
    <span className={["inline-flex max-w-full min-w-0 items-center gap-1", className].filter(Boolean).join(" ")}>
      <span className={ellipsis ? "min-w-0 truncate" : "min-w-0 break-all"}>{children ?? textToCopy}</span>
      <Button label={`Copy ${textLabel}`} variant="ghost" size="sm" isIconOnly icon={copied ? <Check className="size-4" /> : <Copy className="size-4" />} onClick={() => void copy()} />
    </span>
  );
}
