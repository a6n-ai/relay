import { RequestAccess } from "./site-header";

/** The dot rises to become the ground the page ends on. Use inside `<PublicPage inverted>`. */
export function Finale({ title, line }: { title: string; line: string }) {
  return (
    <section className="finale" aria-labelledby="finale-title">
      <span className="sun" aria-hidden />
      <div className="wrap">
        <h2 id="finale-title">{title}</h2>
        <p>{line}</p>
        <RequestAccess hero />
      </div>
    </section>
  );
}
