import { Button } from "@foundry/ui/button";
import { inertLinks, letterSrcDoc } from "./letter-frame";
import { FormItem } from "@foundry/ui/form";

// No allow-scripts and no allow-same-origin: the letter gets an opaque origin and runs nothing.
export function LetterView({
  htmlSafe,
  text,
  blockedRemote,
  images,
  onShowImages,
  draft = false,
}: {
  htmlSafe: string | null;
  text: string | null;
  blockedRemote: number;
  images: boolean;
  onShowImages: () => void;
  draft?: boolean; // unsanitized editor content: the frame gets no permissions at all, so not even a link can leave it
}) {
  return (
    <FormItem>
      {htmlSafe === null ? (
        <pre className="rounded-lg border border-border p-4 text-sm break-words whitespace-pre-wrap">{text ?? "Content no longer available"}</pre>
      ) : (
        <div className={`${draft ? "h-96" : "h-[32rem]"} resize-y overflow-hidden rounded-lg border border-border`}>
          <iframe
            title="Message content"
            sandbox={draft ? "" : "allow-popups allow-popups-to-escape-sandbox"}
            referrerPolicy="no-referrer"
            srcDoc={letterSrcDoc(draft ? inertLinks(htmlSafe) : htmlSafe, !images)}
            className="block size-full border-0"
          />
        </div>
      )}
      {blockedRemote > 0 ? (
        <Button variant="outline" className="w-fit" onClick={onShowImages}>
          Show images ({blockedRemote} blocked)
        </Button>
      ) : null}
    </FormItem>
  );
}
