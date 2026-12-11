import { Fragment } from "react";
import { linkifyText } from "../shared/linkify";

export function LinkifiedText({
  text,
  linkClassName = "underline underline-offset-2 break-all",
}: {
  text: string;
  linkClassName?: string;
}) {
  const segments = linkifyText(text);
  return (
    <>
      {segments.map((seg, i) =>
        seg.kind === "link" ? (
          <a key={i} href={seg.href} target="_blank" rel="noopener noreferrer" className={linkClassName}>
            {seg.text}
          </a>
        ) : (
          <Fragment key={i}>{seg.text}</Fragment>
        ),
      )}
    </>
  );
}
