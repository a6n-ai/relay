import { Button } from "@foundry/ui/admin/button";
import { Link } from "@tanstack/react-router";
import { DOCS_BASE } from "../../shared/site";
import { ConsoleTour } from "./console-tour";
import { Finale } from "./finale";
import { Handoff } from "./handoff";
import { Refusals } from "./refusals";
import { Retries } from "./retries";
import { Setup } from "./setup";
import { PublicPage, Quickstart, RequestAccess } from "./site-header";
import { WaysIn } from "./ways-in";

const FAQ = [
  {
    q: "Do I need Cloudflare?",
    a: "No. Any server that can make an HTTPS request can send through Relay. The service binding is there if you already run Workers.",
  },
  {
    q: "Will Relay tell my server about bounces?",
    a: "Not by webhook yet. Deliveries, bounces, complaints, opens and clicks appear on the message’s timeline in the console. The one webhook event today is a letter arriving at your address.",
  },
  {
    q: "Can receipts and campaigns share a workspace?",
    a: "Yes. Every message carries a stream: transactional, tracked or marketing. The stream sets the default sender and which opt-outs apply.",
  },
  {
    q: "Can a campaign use the people in my own database?",
    a: "Yes. Give your app an audience hook, an HTTPS address on your server. Relay asks it for the people to send to, a page at a time.",
  },
  { q: "Do my customers need a Relay login?", a: "No. Your product talks to Relay with its own key. Only the people you invite to the workspace sign in." },
  { q: "How is Relay licensed?", a: "Under the Server Side Public License (SSPL 1.0), with a commercial license on request." },
] as const;

export function Landing() {
  return (
    <PublicPage inverted>
      <section className="hero wrap" aria-labelledby="hero">
        <h1 id="hero">Every handoff your email makes, on record</h1>
        <div className="pitch">
          <p>Relay sends email for your product and logs what happens to it.</p>
          <div className="actions">
            <Quickstart />
            <RequestAccess hero />
          </div>
        </div>
        <Handoff />
      </section>

      <section className="wrap" aria-labelledby="send-title">
        <h2 id="send-title">Two ways to hand one over</h2>
        <WaysIn />
      </section>

      <section className="wrap" aria-labelledby="console-title">
        <div className="split">
          <h2 id="console-title">A console for whoever answers for the email</h2>
          <p>Support, marketing and engineering look at the same record. No one has to ask a developer whether it went out.</p>
        </div>
        <ConsoleTour />
      </section>

      <Refusals />

      <section className="wrap" aria-labelledby="receive-title">
        <div className="split">
          <h2 id="receive-title">Replies come back, even if you’re down</h2>
          <p>
            Give an app an address on your domain. Relay stores each letter that arrives, then posts it to your server with a{" "}
            <a href={`${DOCS_BASE}/webhooks/signatures/`}>signature you can check</a>. Drag the outage and see which attempt lands.
          </p>
        </div>
        <Retries />
      </section>

      <section className="wrap" aria-labelledby="start-title">
        <h2 id="start-title">Ten minutes to a first message, plus DNS</h2>
        <Setup />
      </section>

      <section className="wrap" aria-labelledby="pricing-title">
        <div className="quote">
          <h2 id="pricing-title">In closed beta, we price it with you</h2>
          <p>There are no public plans yet. We quote for what you send, then invoice you by hand.</p>
          <Button variant="outline" className="outlined" render={<Link viewTransition to="/pricing" />}>
            See how pricing works
          </Button>
        </div>
      </section>

      <section className="wrap faq" aria-labelledby="faq-title">
        <h2 id="faq-title">Before you ask</h2>
        <div>
          {FAQ.map((f, i) => (
            <details key={f.q} open={i === 0}>
              <summary>
                <span className="pick" aria-hidden />
                {f.q}
              </summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <Finale title="Hand us your first message" line="Access is by invite. Tell us what you send, and we reply by email." />
    </PublicPage>
  );
}
