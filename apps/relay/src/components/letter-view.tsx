import { Button } from "@foundry/ui/button";
import { FormItem } from "@foundry/ui/form";
import { useCallback, useEffect, useRef, useState } from "react";
import { inertLinks, isPlainLetter, letterSrcDoc } from "./letter-frame";
import { LinkifiedText } from "./linkified-text";

// No allow-same-origin: the letter keeps an opaque origin, and only the hashed height script can run in it.
export function LetterFrame({
  htmlSafe,
  images,
  draft = false,
  embedded = false,
}: {
  htmlSafe: string;
  images: boolean;
  draft?: boolean;
  embedded?: boolean;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  // The frame can load before this component is listening, so ask once more.
  const measure = useCallback(() => iframeRef.current?.contentWindow?.postMessage("measure", "*"), []);

  useEffect(() => {
    if (draft) return;
    const onHeight = (e: MessageEvent) => {
      const next: unknown = e.data?.relayHeight;
      if (e.source !== iframeRef.current?.contentWindow || typeof next !== "number") return;
      setHeight(Math.min(Math.max(48, next), 20_000));
    };
    window.addEventListener("message", onHeight);
    measure();
    return () => window.removeEventListener("message", onHeight);
  }, [draft, htmlSafe, images, measure]);

  return (
    <div
      className={
        draft
          ? "h-96 resize-y overflow-hidden rounded-lg border border-border bg-white"
          : embedded
            ? "overflow-hidden bg-white"
            : "overflow-hidden rounded-lg border border-border bg-white"
      }
    >
      <iframe
        ref={iframeRef}
        title="Message content"
        sandbox={draft ? "" : "allow-scripts allow-popups allow-popups-to-escape-sandbox"}
        referrerPolicy="no-referrer"
        srcDoc={letterSrcDoc(draft ? inertLinks(htmlSafe) : htmlSafe, !images, !draft)}
        onLoad={measure}
        style={draft ? undefined : { height: height !== null ? `${height}px` : "160px" }}
        className={draft ? "block size-full border-0" : "block w-full border-0"}
      />
    </div>
  );
}

function TextLetter({ children }: { children: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 text-sm leading-6 break-words whitespace-pre-wrap">
      <LinkifiedText text={children} linkClassName="break-all text-link underline" />
    </div>
  );
}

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
      {asText ? <TextLetter>{text?.trim() || "Content no longer available"}</TextLetter> : <LetterFrame htmlSafe={htmlSafe!} images={images} draft={draft} />}
      )}
      {blockedRemote > 0 ? (
        <Button variant="outline" className="w-fit" onClick={onShowImages}>
          Show images ({blockedRemote} blocked)
        </Button>
      ) : null}
    </FormItem>
  );
}
