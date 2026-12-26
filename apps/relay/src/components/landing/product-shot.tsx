import phoneDark from "./shots/sent-phone-dark.webp";
import phoneLight from "./shots/sent-phone-light.webp";
import wideDark from "./shots/sent-dark.webp";
import wideLight from "./shots/sent-light.webp";

const ALT = "The Sent page of the Relay console: emails with their time, subject and status, such as Sent, Opened and Suppressed.";

/** The real console with example mail in it. A whole window is unreadable on a phone, so phones get the console as a phone shows it. */
function Shot({ className, wide, phone }: { className: string; wide: string; phone: string }) {
  return (
    <picture className={className}>
      <source media="(max-width: 47.99rem)" srcSet={phone} width={780} height={1240} />
      <img src={wide} alt={ALT} width={2560} height={1600} loading="lazy" decoding="async" />
    </picture>
  );
}

export function ProductShot() {
  return (
    <figure className="product">
      <div className="shot">
        <Shot className="on-dark" wide={wideDark} phone={phoneDark} />
        <Shot className="on-light" wide={wideLight} phone={phoneLight} />
      </div>
      <figcaption>The Relay console, with example mail</figcaption>
    </figure>
  );
}
