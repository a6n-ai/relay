import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button } from "../src/components/kit/button";

// Stands in for the router's Link: it goes wherever its `to` says.
const Probe = ({ to, children }: { to: string; children?: React.ReactNode }) => createElement("a", { "data-to": to }, children);

describe("a button drawn as a link", () => {
  it("keeps the link's own destination", () => {
    const html = renderToString(createElement(Button, { render: createElement(Probe, { to: "/domains/addresses/new" }) }, "Add address"));
    expect(html).toContain('data-to="/domains/addresses/new"');
    expect(html).toContain("Add address");
  });
});
