import { type CSSProperties, useState } from "react";

type Message = {
  to: string;
  subject: string;
  status: "Sent" | "Queued" | "Suppressed" | "Failed";
  when: string;
  /** Timeline entries, labelled as the console labels them (src/routes/_app/messages_.$messageId.tsx). */
  log: readonly (readonly [label: string, at: string, waited?: string])[];
  note: string;
};

const MESSAGES: readonly Message[] = [
  {
    to: "ada@northwind.test",
    subject: "Your receipt",
    status: "Sent",
    when: "12:04",
    log: [
      ["Queued", "12:04:11"],
      ["Sent", "12:04:12"],
      ["Delivery", "12:04:14"],
      ["Open", "12:31:40", "27 minutes"],
    ],
    note: "Sent means it left Relay. The timeline keeps going: the mailbox took it two seconds later, and Ada opened it at 12:31.",
  },
  { to: "sam@northwind.test", subject: "Welcome aboard", status: "Queued", when: "12:04", log: [["Queued", "12:04:58"]], note: "Relay has it and will send it next." },
  { to: "lee@northwind.test", subject: "Spring sale", status: "Suppressed", when: "11:58", log: [["Queued", "11:58:03"]], note: "Lee unsubscribed, so nothing was sent." },
  {
    to: "mia@northwind.test",
    subject: "Reset your password",
    status: "Failed",
    when: "11:41",
    log: [
      ["Queued", "11:41:20"],
      ["Failed", "11:49:02", "7 minutes"],
    ],
    note: "Five attempts, none accepted.",
  },
];
const COLUMNS = ["To", "Subject", "Status", "When"] as const;

/** Where each entry sits along the line, in lengths from the start. */
const positions = (log: Message["log"]) => {
  let at = 0;
  return log.map(([, , waited], i) => (at += i === 0 ? 0 : waited ? 2 : 1));
};

/** The Messages table. Choosing a row plays that message's timeline above it. */
export function MessageLog() {
  const [open, setOpen] = useState(MESSAGES[0]);
  const stopped = open.status === "Suppressed" || open.status === "Failed";
  const at = positions(open.log);
  return (
    <>
      <div className="log" aria-live="polite">
        <div key={open.to} className="line" data-stopped={stopped ? "" : undefined} style={{ "--at": at.at(-1) } as CSSProperties}>
          <ol aria-label={`Timeline for ${open.subject}`}>
            {open.log.map(([label, time], i) => {
              const waited = open.log[i + 1]?.[2];
              return (
                <li key={label} style={{ gridColumn: `${at[i] + 1} / ${i + 1 < at.length ? at[i + 1] + 1 : -1}` }}>
                  <span>{label}</span>
                  <time>{time}</time>
                  {waited ? <span className="waited">{waited}</span> : null}
                </li>
              );
            })}
          </ol>
          <span className="carrier" aria-hidden>
            <span className="disc" />
          </span>
        </div>
        <p>{open.note}</p>
      </div>
      <table>
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {MESSAGES.map((m) => (
            <tr key={m.to} data-open={m === open ? "" : undefined}>
              <td>
                <button type="button" aria-pressed={m === open} onClick={() => setOpen(m)}>
                  {m.to}
                </button>
              </td>
              <td>
                {m.subject}
                <time>{m.when}</time>
              </td>
              <td data-status={m.status}>{m.status}</td>
              <td>{m.when}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="example">Example data</p>
    </>
  );
}
