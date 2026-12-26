import { Button } from "@foundry/ui/admin/button";
import { Link } from "@tanstack/react-router";
import { Track } from "./handoff";
import { PublicPage, Quickstart } from "./site-header";

const STATIONS = ["Your browser", "Relay", "The page", "You, reading it"] as const;
const STOPPED = { at: 1, held: true, records: ["GET", "404 not found"] };

export function NotFoundPage() {
  return (
    <PublicPage>
      <div className="wrap missing hero">
        <h1>This one stopped at Relay</h1>
        <div className="pitch">
          <p>There is no page at this address. It may have moved, or the link has a typo.</p>
          <div className="actions">
            <Quickstart />
            <Button size="lg" className="go h-12 px-8 text-base" render={<Link viewTransition to="/" />}>
              <span className="run" aria-hidden />
              <span className="label">Go to the home page</span>
            </Button>
          </div>
        </div>
        <figure className="handoff" aria-label="Your request reached Relay, which has no page to hand on">
          <Track stations={STATIONS} frame={STOPPED} />
        </figure>
      </div>
    </PublicPage>
  );
}
