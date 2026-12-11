import { Button } from "@foundry/ui/button";
import { inertLinks, isPlainLetter, letterSrcDoc } from "./letter-frame";
import { FormItem } from "@foundry/ui/form";

const URLS = /(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]])/g;

function TextLetter({ children }: { children: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 text-sm leading-6 break-words whitespace-pre-wrap">
      {children.split(URLS).map((part, i) =>
        i % 2 ? (
          <a key={i} href={part} target="_blank" rel="noopener noreferrer" className="break-all text-link underline">
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </div>
  );
}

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
  const asText = htmlSafe === null || (!draft && !!text?.trim() && blockedRemote === 0 && isPlainLetter(htmlSafe));
  return (
    <FormItem>
      {asText ? (
        <TextLetter>{text?.trim() || "Content no longer available"}</TextLetter>
      ) : (
        <div className={`${draft ? "h-96" : "h-[32rem]"} resize-y overflow-hidden rounded-lg border border-border`}>
          <iframe
            title="Message content"
            sandbox={draft ? "" : "allow-popups allow-popups-to-escape-sandbox"}
            referrerPolicy="no-referrer"
            srcDoc={letterSrcDoc(draft ? inertLinks(htmlSafe!) : htmlSafe!, !images)}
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
