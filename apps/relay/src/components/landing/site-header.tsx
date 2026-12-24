import { Button } from "@foundry/ui/admin/button";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import "./landing.css";
import { DOCS_BASE } from "../../shared/site";
import { RelayMark } from "../relay-mark";

export const Wrap = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <div className={`mx-auto w-full max-w-6xl px-4 sm:px-8 ${className}`}>{children}</div>
);

export const big = (hero?: boolean) => (hero ? "h-11 px-5 text-base" : "");

export const Docs = ({ href = `${DOCS_BASE}/`, hero }: { href?: string; hero?: boolean }) => (
  <Button variant="outline" size={hero ? "lg" : "default"} className={`ld-docs ${big(hero)}`} render={<a href={href} />}>
    Docs
  </Button>
);

export const SignIn = ({ hero }: { hero?: boolean }) => (
  <Button variant="outline" size={hero ? "lg" : "default"} className={`ld-signin ${big(hero)}`} render={<Link to="/sign-in" search={{ redirect: undefined }} />}>
    Sign in
  </Button>
);

export const RequestAccess = ({ hero }: { hero?: boolean }) => (
  <Button size={hero ? "lg" : "default"} className={big(hero)} render={<Link to="/request-access" />}>
    Request access
  </Button>
);

export function SiteHeader() {
  return (
    <header className="border-b">
      <Wrap className="flex h-14 items-center justify-between">
        <RelayMark />
        <nav aria-label="Primary" className="flex items-center gap-2">
          <Button variant="ghost" className="hidden sm:inline-flex" render={<a href={`${DOCS_BASE}/`} />}>
            Docs
          </Button>
          <Button variant="ghost" className="hidden sm:inline-flex" render={<Link to="/pricing" />}>
            Pricing
          </Button>
          <SignIn />
          <RequestAccess />
        </nav>
      </Wrap>
    </header>
  );
}

const footerLink = "ld-link inline-flex min-h-6 items-center hover:text-foreground";

export function SiteFooter() {
  return (
    <footer>
      <Wrap className="flex flex-col gap-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <span>Relay by a6n. © {new Date().getFullYear()}</span>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-1">
          <a href={`${DOCS_BASE}/`} className={footerLink}>
            Docs
          </a>
          <Link to="/pricing" className={footerLink}>
            Pricing
          </Link>
          <Link to="/sign-in" search={{ redirect: undefined }} className={footerLink}>
            Sign in
          </Link>
          <Link to="/request-access" className={footerLink}>
            Request access
          </Link>
          <a href="mailto:support@a6n.ai" className={footerLink}>
            support@a6n.ai
          </a>
          <a href="mailto:sales@a6n.ai" className={footerLink}>
            sales@a6n.ai
          </a>
        </nav>
      </Wrap>
    </footer>
  );
}

// The frame for a public page that is not the landing page: header, one main region, footer.
export function PublicPage({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <div className="mx-auto flex min-h-[calc(100svh-3.5rem)] max-w-6xl flex-col border-x">
        <main id="main" className="flex-1">
          {children}
        </main>
        <SiteFooter />
      </div>
    </div>
  );
}
