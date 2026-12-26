import { Button } from "@foundry/ui/admin/button";
import { Link } from "@tanstack/react-router";
import { Finale } from "./finale";
import { Mailboxes } from "./mailboxes";
import { ProductShot } from "./product-shot";
import { RecordDrawer } from "./record-drawer";
import { Refusals } from "./refusals";
import { Setup } from "./setup";
import { PublicPage, Quickstart, RequestAccess } from "./site-header";
import { Story } from "./story";
import { WaysIn } from "./ways-in";

const FAQ = [
  {
    q: "What do I need to send?",
    a: "A server that can make an HTTPS request, an API key and a domain you can add DNS records to. There is no SDK to install.",
  },
  {
    q: "Can my AI set Relay up for me?",
    a: "Yes. Connect Claude, Cursor or another AI app that supports MCP and sign in. It can add your domain, write templates, send email and read replies, within your role. Your account needs our approval first.",
  },
  {
    q: "How many mailboxes can we have?",
    a: "Up to 100 while Relay is in beta. You pay for the storage your mail uses, in GB, and not for each person.",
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
          <p className="lead">Relay sends your product’s email, gives your team mailboxes, and keeps what happened to each message.</p>
          <div className="actions">
            <RequestAccess hero />
            <Quickstart />
          </div>
        </div>
        <RecordDrawer />
      </section>

      <Story />

      <section className="wrap" aria-labelledby="mail-title">
        <h2 id="mail-title" className="said">
          Mailboxes for your team. <span>On your domain, beside the mail your product sends.</span>
        </h2>
        <Mailboxes />
      </section>

      <section className="wrap" aria-labelledby="console-title">
        <h2 id="console-title" className="said">
          “Did it go out?” <span>Anyone on your team can look, without asking a developer.</span>
        </h2>
        <ProductShot />
      </section>

      <section className="wrap" aria-labelledby="send-title">
        <h2 id="send-title" className="said">
          Bring your own language. <span>Any HTTP client will do.</span>
        </h2>
        <WaysIn />
      </section>

      <section className="refusals" aria-labelledby="no-title">
        <div className="wrap">
          <h2 id="no-title" className="said">
            It says no, and says why. <span>Mail that would hurt your domain stops here.</span>
          </h2>
          <Refusals />
        </div>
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
