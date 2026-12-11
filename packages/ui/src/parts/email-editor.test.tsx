import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmailEditor } from "./email-editor";

// CodeMirror needs a real layout engine; a textarea stands in for the pane, which has its own contract (value in, onChange out).
vi.mock("./email-code-pane", () => ({
  default: ({ value, onChange, readOnly }: { value: string; onChange: (v: string) => void; readOnly?: boolean }) => (
    <textarea aria-label="Email HTML" value={value} readOnly={readOnly} onChange={(e) => onChange(e.target.value)} />
  ),
}));

afterEach(cleanup);

const DOC = "<html><body><p>Hi</p></body></html>";
const vars = ["contact.name"];

describe("EmailEditor", () => {
  it("shows the html without our hidden preheader block", async () => {
    render(<EmailEditor value={'<html><body><div data-relay-preheader style="display:none">Teaser</div><p>Hi</p></body></html>'} onChange={vi.fn()} variables={vars} />);
    const pane = (await screen.findByLabelText("Email HTML")) as HTMLTextAreaElement;
    expect(pane.value).not.toContain("data-relay-preheader");
    expect((screen.getByLabelText("Preheader") as HTMLInputElement).value).toBe("Teaser");
  });

  it("keeps the preheader when the html is edited", async () => {
    const onChange = vi.fn();
    render(<EmailEditor value={'<html><body><div data-relay-preheader style="display:none">Teaser</div><p>Hi</p></body></html>'} onChange={onChange} variables={vars} />);
    fireEvent.change(await screen.findByLabelText("Email HTML"), { target: { value: DOC.replace("Hi", "Hello") } });
    const next = onChange.mock.calls.at(-1)![0] as string;
    expect(next).toContain("<p>Hello</p>");
    expect(next.match(/data-relay-preheader/g)).toHaveLength(1);
    expect(next).toContain("Teaser");
  });

  it("sets the preheader once, however often it changes", async () => {
    let value = DOC;
    const onChange = vi.fn((v: string) => (value = v));
    const { rerender } = render(<EmailEditor value={value} onChange={onChange} variables={vars} />);
    fireEvent.change(screen.getByLabelText("Preheader"), { target: { value: "first teaser" } });
    rerender(<EmailEditor value={value} onChange={onChange} variables={vars} />);
    fireEvent.change(screen.getByLabelText("Preheader"), { target: { value: "second teaser" } });
    expect(value.match(/data-relay-preheader/g)).toHaveLength(1);
    expect(value).toContain("second teaser");
    expect(value).not.toContain("first teaser");
  });

  it("clearing the preheader removes the block", () => {
    const onChange = vi.fn();
    render(<EmailEditor value={'<html><body><div data-relay-preheader style="display:none">Teaser</div><p>Hi</p></body></html>'} onChange={onChange} variables={vars} />);
    fireEvent.change(screen.getByLabelText("Preheader"), { target: { value: "" } });
    expect(onChange.mock.calls.at(-1)![0]).not.toContain("data-relay-preheader");
  });

  it("follows the value in the preview", () => {
    render(<EmailEditor value={DOC} onChange={vi.fn()} variables={vars} />);
    expect(screen.getByTitle("Email preview").getAttribute("srcdoc")).toContain("<p>Hi</p>");
  });

  it("is read-only when disabled", () => {
    render(<EmailEditor value={DOC} onChange={vi.fn()} variables={vars} disabled />);
    expect((screen.getByLabelText("Preheader") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Format" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("cannot format nothing", () => {
    render(<EmailEditor value="" onChange={vi.fn()} variables={vars} />);
    expect((screen.getByRole("button", { name: "Format" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
