import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EmailPreview, fillSamples } from "./email-preview";

afterEach(cleanup);

describe("fillSamples", () => {
  it("replaces a merge field with its sample", () => {
    expect(fillSamples("Hi {{contact.first_name|there}}", { "contact.first_name": "Priya" })).toBe("Hi Priya");
  });
  it("uses the fallback when there is no sample", () => {
    expect(fillSamples("Hi {{contact.first_name|there}}", {})).toBe("Hi there");
  });
  it("leaves a field with no sample and no fallback as written", () => {
    expect(fillSamples("Hi {{unknown.key}}", {})).toBe("Hi {{unknown.key}}");
  });
});

describe("EmailPreview", () => {
  it("shows the html in a sandbox that cannot run scripts", () => {
    render(<EmailPreview html="<p>x</p><script>alert(1)</script>" />);
    const frame = screen.getByTitle("Email preview");
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("srcdoc")).toContain("<p>x</p>");
  });
  it("says so when there is no content", () => {
    render(<EmailPreview html="" />);
    expect(screen.getByText("No content yet")).toBeTruthy();
    expect(screen.queryByTitle("Email preview")).toBeNull();
  });
  it("switches between desktop and mobile width", () => {
    render(<EmailPreview html="<p>x</p>" />);
    expect(screen.getByTitle("Email preview").getAttribute("data-device")).toBe("desktop");
    fireEvent.click(screen.getByRole("tab", { name: "Mobile width" }));
    expect(screen.getByTitle("Email preview").getAttribute("data-device")).toBe("mobile");
  });
});
