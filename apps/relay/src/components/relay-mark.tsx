import { cn } from "@foundry/ui/cn";
import { Link } from "@tanstack/react-router";
import { focusRing } from "./lib/focus";

// A star, the sign for "anything", with one arm letting go of a message.
export function RelayStar() {
  return (
    <svg aria-hidden="true" viewBox="0 0 64 64" className="size-5 overflow-visible text-(--relay-blue)">
      <path d="M32 32H55M32 32 43.5 51.92M32 32 20.5 51.92M32 32H9M32 32 20.5 12.08M32 32 36.5 24.21" fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round" />
      {/* Hover moves the dot away: a message about to leave. */}
      <circle cx="45" cy="9.48" r="6.5" fill="currentColor" className="transition-transform group-hover:translate-x-[2px] group-hover:-translate-y-[3.5px] motion-reduce:transition-none" />
    </svg>
  );
}

// The Relay mark, linked home. Signed out, "/" is the landing page; signed in, it is Overview.
export function RelayMark() {
  return (
    <Link
      to="/"
      aria-label="Relay home"
      className={cn(focusRing, "group flex items-center gap-2 rounded-(--ui-radius-control) text-base font-semibold tracking-tight focus-visible:ring-offset-2 focus-visible:ring-offset-background")}
    >
      <RelayStar />
      Relay
    </Link>
  );
}
