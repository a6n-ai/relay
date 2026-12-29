import { Skeleton as AstryxSkeleton } from "@astryxdesign/core/Skeleton";

// The classes size the box; the Astryx skeleton fills it.
export function Skeleton({ className }: { className?: string }) {
  return (
    <div className={className} aria-hidden>
      <AstryxSkeleton width="100%" height="100%" radius={className?.includes("rounded-full") ? "rounded" : undefined} />
    </div>
  );
}
