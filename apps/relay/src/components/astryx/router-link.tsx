import { useRouter } from "@tanstack/react-router";
import { type AnchorHTMLAttributes, forwardRef, type MouseEvent } from "react";

// Astryx links carry an href. A plain click goes through the router; modified clicks stay the browser's.
export const RouterLink = forwardRef<HTMLAnchorElement, AnchorHTMLAttributes<HTMLAnchorElement>>(function RouterLink({ href, onClick, target, children, ...rest }, ref) {
  const router = useRouter();
  function follow(e: MouseEvent<HTMLAnchorElement>) {
    onClick?.(e);
    if (!href?.startsWith("/") || target || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    router.history.push(href);
  }
  return (
    <a ref={ref} href={href} target={target} onClick={follow} {...rest}>
      {children}
    </a>
  );
});
