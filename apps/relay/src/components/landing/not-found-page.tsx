import { Button } from "@foundry/ui/admin/button";
import { Link } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { PublicPage, Quickstart } from "./site-header";

const BLANKS = [1, 2, 3, 4];

/** The landing page's drawer, with nothing filed under this address. */
export function NotFoundPage() {
  return (
    <PublicPage>
      <section className="opening wrap" aria-labelledby="missing">
        <div>
          <h1 id="missing">No record of this page</h1>
          <p className="lead">It may have moved, or the link has a typo.</p>
          <div className="actions">
            <Button size="lg" className="go h-12 px-6 text-base" render={<Link viewTransition to="/" />}>
              Go to the home page
            </Button>
            <Quickstart />
          </div>
        </div>
        <div className="drawer" aria-hidden>
          <div className="cards">
            <div className="card" data-tone="failed" data-front="" style={{ "--d": 0, zIndex: 9 } as CSSProperties}>
              <p className="tab">
                <span>GET</span>
                <b>404 not found</b>
              </p>
              <div className="body">
                <p className="subject">Nothing filed here</p>
                <ol className="steps">
                  <li data-tone="queued" style={{ "--n": 0 } as CSSProperties}>
                    <strong>Asked for</strong>
                  </li>
                  <li data-tone="failed" style={{ "--n": 1 } as CSSProperties}>
                    <strong>Not found</strong>
                  </li>
                </ol>
              </div>
            </div>
            {BLANKS.map((d) => (
              <div key={d} className="card blank" data-near="" style={{ "--d": d, zIndex: 9 - d } as CSSProperties} />
            ))}
          </div>
        </div>
      </section>
    </PublicPage>
  );
}
