import { Button } from "@foundry/ui/admin/button";
import { Link } from "@tanstack/react-router";
import { Features } from "./features";
import { Finale } from "./finale";
import { ProductShot } from "./product-shot";
import { RecordDrawer } from "./record-drawer";
import { Setup } from "./setup";
import { PublicPage, Quickstart, RequestAccess } from "./site-header";
import { WaysIn } from "./ways-in";

const FAQ = [
  {
    q: "What do I need to send?",
    a: "A server that can make an HTTPS request, an API key and a domain you can add DNS records to. There is no SDK to install.",
  },
  {
    q: "Will Relay tell my server about bounces?",
    a: "Yes. A webhook can report bounces, spam complaints and letters that arrive. Deliveries, opens and clicks appear on the message’s timeline in the console.",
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
      <section className="opening wrap" aria-labelledby="hero">
        <div>
          <h1 id="hero">Every email, on record</h1>
          <p className="lead">Relay sends email for your product and keeps what happened to each one.</p>
          <div className="actions">
            <RequestAccess hero />
            <Quickstart />
          </div>
        </div>
        <RecordDrawer />
      </section>

      <section className="wrap" aria-labelledby="console-title">
        <h2 id="console-title" className="said">
          “Did it go out?” <span>Anyone on your team can look, without asking a developer.</span>
        </h2>
        <ProductShot />
      </section>

      <section className="wrap" aria-labelledby="send-title">
        <h2 id="send-title" className="said">
          One request sends it. <span>No SDK to install.</span>
        </h2>
        <WaysIn />
      </section>

      <section className="wrap" aria-labelledby="more-title">
        <h2 id="more-title" className="said">
          It handles what comes next. <span>Replies, bounces, opt-outs and your own downtime.</span>
        </h2>
        <Features />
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
