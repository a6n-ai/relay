/** The quickstart's order (docs: quickstart). Each step leaves something behind, and the sender is built from the domain above it. */
export function Setup() {
  return (
    <ol className="setup">
      <li>
        <h3>Create a key</h3>
        <p>It belongs to one app. Relay shows it once, so copy it then.</p>
        <code>rk_…</code>
      </li>
      <li>
        <h3>Verify your domain</h3>
        <p>Add the DNS records Relay gives you, then click Check now.</p>
        <code>northwind.test</code>
      </li>
      <li>
        <h3>Add a sender</h3>
        <p>Pick an address on that domain and the app that sends from it.</p>
        <code>
          <span className="added">hello@</span>
          <span className="carried">northwind.test</span>
        </code>
      </li>
      <li>
        <h3>Send</h3>
        <p>Your message is the newest row in Messages, timeline and all.</p>
        <code>
          <span className="disc" aria-hidden />
          202 queued
        </code>
      </li>
    </ol>
  );
}
