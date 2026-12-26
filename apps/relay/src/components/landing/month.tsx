import { useState } from "react";

/** What a new workspace starts with, in thousands (docs: sending/limits). One block of the field is a thousand messages. */
const START = 10;
const BLOCKS = Array.from({ length: START }, (_, i) => i);

function answerFor(thousands: number): string {
  if (thousands > START) return "More than 10,000 a month. Tell us how many, and we quote for that.";
  if (thousands === START) return "10,000 a month is exactly what a new workspace starts with.";
  return `${thousands},000 a month is within what a new workspace starts with.`;
}

/** The starting monthly limit, one dot a message. The slider lights as many as the visitor sends. */
export function Month() {
  const [thousands, setThousands] = useState(4);
  const answer = answerFor(thousands);
  return (
    <figure className="month">
      <div className="ask-volume">
        <p className="verdict">{answer}</p>
        <div className="volume">
          <label htmlFor="volume">Messages you send a month</label>
          <input
            id="volume"
            type="range"
            min={1}
            max={START + 1}
            value={thousands}
            aria-valuetext={answer}
            onChange={(e) => setThousands(Number(e.target.value))}
          />
          <div className="ends" aria-hidden>
            <span>1,000</span>
            <span>More than 10,000</span>
          </div>
        </div>
      </div>
      <div className="field" role="img" aria-label={`Ten thousand dots in ten blocks, ${Math.min(thousands, START)} of them lit${thousands > START ? ", and more waiting outside" : ""}`}>
        {BLOCKS.map((b) => (
          <span key={b} data-lit={b < thousands ? "" : undefined} />
        ))}
        <span className="over" data-lit={thousands > START ? "" : undefined} />
      </div>
      <figcaption>
        <p>Each dot is one message. The whole field is what a new workspace can send in a month.</p>
        <p>Each key can make 600 requests a minute. We also set a daily limit for each workspace, and raise limits when your sending history supports it.</p>
      </figcaption>
    </figure>
  );
}
