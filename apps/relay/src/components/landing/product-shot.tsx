import listDark from "./shots/sent-dark.webp";
import listLight from "./shots/sent-light.webp";
import recordDark from "./shots/record-dark.webp";
import recordLight from "./shots/record-light.webp";

/** Photographs of the real console with example mail in it. The browser fetches only the pair for the current theme. */
function Shot({ dark, light, alt, className, size: [width, height] }: { dark: string; light: string; alt: string; className: string; size: readonly [number, number] }) {
  return (
    <div className={`shot ${className}`}>
      <img className="on-dark" src={dark} alt={alt} width={width} height={height} loading="lazy" decoding="async" />
      <img className="on-light" src={light} alt={alt} width={width} height={height} loading="lazy" decoding="async" />
    </div>
  );
}

export function ProductShot() {
  return (
    <figure className="product">
      <Shot className="back" size={[2560, 1600]} dark={listDark} light={listLight} alt="The Sent page of the Relay console: twelve emails with their time, recipient, subject and status." />
      <Shot className="over" size={[680, 1140]} dark={recordDark} light={recordLight} alt="The record of one email in the console: queued, sent, delivered, opened and clicked." />
      <figcaption>The Relay console, with example mail</figcaption>
    </figure>
  );
}
