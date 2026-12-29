import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";

export function LoadFailed({ message = "Could not load. Try again.", onRetry, className }: { message?: string; onRetry?: () => void; className?: string }) {
  return <Banner status="error" role="alert" title={message} className={className} endContent={onRetry ? <Button label="Retry" variant="secondary" size="sm" onClick={onRetry} /> : undefined} />;
}
