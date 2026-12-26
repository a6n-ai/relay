import { Button } from "@foundry/ui/admin/button";
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import "./landing.css";
import { DOCS_BASE } from "../../shared/site";
import { RelayMark } from "../relay-mark";

export const Quickstart = () => (
  <Button variant="outline" size="lg" className={"quiet h-12 px-8 text-base"} render={<a href={`${DOCS_BASE}/quickstart/`} />}>
    Read the quickstart
  </Button>
);

export const RequestAccess = ({ hero }: { hero?: boolean }) => (
  <Button size={hero ? "lg" : "default"} className={hero ? "go h-12 px-8 text-base" : "go px-6"} render={<Link viewTransition to="/request-access" />}>
    <span className="run" aria-hidden />
    <span className="label">Request access</span>
  </Button>
);

const SignIn = () => (
  <Link viewTransition to="/sign-in" search={{ redirect: undefined }}>
    Sign in
  </Link>
);

const SiteLinks = () => (
  <>
    <a href={`${DOCS_BASE}/`}>Docs</a>
    <Link viewTransition to="/pricing">Pricing</Link>
    <SignIn />
  </>
);

function SiteHeader() {
  const [open, setOpen] = useState(false);
  return (
    <header className="site-header">
      <div className="wrap bar">
        <RelayMark />
        <span className="stage-note">Closed beta</span>
        <nav className="wide" aria-label="Primary">
          <SiteLinks />
        </nav>
        <RequestAccess />
        <Button variant="outline" className="menu-button" popoverTarget="site-menu">
          {open ? "Close" : "Menu"}
        </Button>
      </div>
      <nav id="site-menu" popover="auto" aria-label="Menu" onToggle={(e) => setOpen(e.newState === "open")}>
        <SiteLinks />
      </nav>
    </header>
  );
}

function FooterGroup({ title, links }: { title: string; links: readonly ReactNode[] }) {
  return (
    <nav aria-label={title}>
      <p>{title}</p>
      <ul>
        {links.map((link, i) => (
          <li key={i}>{link}</li>
        ))}
      </ul>
    </nav>
  );
}

function SiteFooter() {
  return (
    <footer className="site-footer">
      <p className="by">
        <span className="disc" aria-hidden />
        Relay by a6n
      </p>
      <FooterGroup
        title="Product"
        links={[<Link viewTransition to="/">Relay</Link>, <Link viewTransition to="/pricing">Pricing</Link>, <Link viewTransition to="/request-access">Request access</Link>, <SignIn />]}
      />
      <FooterGroup
        title="Docs"
        links={[
          <a href={`${DOCS_BASE}/quickstart/`}>Quickstart</a>,
          <a href={`${DOCS_BASE}/api/`}>API reference</a>,
          <a href={`${DOCS_BASE}/worker-binding/`}>Worker binding</a>,
          <a href={`${DOCS_BASE}/help/errors/`}>Errors</a>,
        ]}
      />
      <FooterGroup title="Contact" links={[<a href="mailto:sales@a6n.ai">sales@a6n.ai</a>, <a href="mailto:support@a6n.ai">support@a6n.ai</a>]} />
    </footer>
  );
}

/** The frame for every public page. `inverted` puts the footer on the ground the landing page ends on. */
export function PublicPage({ children, inverted }: { children: ReactNode; inverted?: boolean }) {
  return (
    <div className="ld">
      <a href="#main" className="skip">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">{children}</main>
      <div className={inverted ? "foot" : undefined}>
        <div className="wrap">
          <SiteFooter />
        </div>
      </div>
    </div>
  );
}
