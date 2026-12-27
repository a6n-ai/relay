import { Button } from "@foundry/ui/admin/button";
import Paperclip from "lucide-react/icons/paperclip";
import { useRef, useState } from "react";
import type { MediaHeader } from "../../shared/whatsapp-template";
import { AttachedFile } from "../attached-file";
import { Field } from "../form/field";
import { fileProblem } from "./upload-file";

export const HEADER_LABEL: Record<MediaHeader, string> = { image: "Photo", video: "Video", document: "Document" };
export type HeaderKind = "none" | "text" | MediaHeader;
export const HEADERS: { value: HeaderKind; label: string }[] = [
  { value: "none", label: "No header" }, { value: "text", label: "Text" }, { value: "image", label: "Photo" }, { value: "video", label: "Video" }, { value: "document", label: "Document" },
];
const ACCEPT: Record<MediaHeader, string> = { image: "image/jpeg,image/png", video: "video/mp4", document: "application/pdf" };

type HeaderFileFieldProps = { id: string; kind: MediaHeader; hint?: string; file: File | null; onChange: (file: File | null) => void; disabled: boolean };

export function HeaderFileField({ id, kind, hint, file, onChange, disabled }: HeaderFileFieldProps) {
  const picker = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  function choose(next: File | undefined) {
    if (picker.current) picker.current.value = "";
    if (!next) return;
    const wrong = ACCEPT[kind].split(",").includes(next.type) ? fileProblem(next) : `Choose a ${kind === "image" ? "JPG or PNG photo" : kind === "video" ? "MP4 video" : "PDF"}.`;
    setError(wrong);
    if (!wrong) onChange(next);
  }

  return (
    <Field id={id} label={HEADER_LABEL[kind]} hint={hint} error={error}>
      <input ref={picker} type="file" accept={ACCEPT[kind]} hidden onChange={(e) => choose(e.target.files?.[0])} />
      {file ? (
        <AttachedFile name={file.name} disabled={disabled} onRemove={() => onChange(null)} />
      ) : (
        <Button id={id} type="button" variant="outline" className="w-fit" disabled={disabled} prefix={<Paperclip className="size-4" aria-hidden />} onClick={() => picker.current?.click()}>
          Choose file
        </Button>
      )}
    </Field>
  );
}
