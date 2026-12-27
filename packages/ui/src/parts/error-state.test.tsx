// @vitest-environment happy-dom
import { toast } from "@foundry/ui/toast";
import { RelayError } from "@relay/sdk";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { DENIED, ErrorState, ErrorToast } from "./error-state";

const shown = () => toast.toasts().map((t) => t.title);
afterEach(() => {
  cleanup();
  act(() => toast.dismiss());
});

it("shows an action's error as a toast and nothing in the page", () => {
  const { container } = render(<ErrorToast message="Add a name to save." />);
  expect(shown()).toContain("Add a name to save.");
  expect(container.textContent).toBe("");
});

it("shows a failed load as a toast and leaves a way to try again", () => {
  render(<ErrorState error={new RelayError("No such list", 404)} onRetry={() => {}} />);
  expect(shown()).toContain("Something went wrong. No such list");
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
});

it("keeps a refused screen quiet", () => {
  render(<ErrorState error={new RelayError("forbidden", 403)} onRetry={() => {}} />);
  expect(screen.getByText(DENIED)).toBeTruthy();
  expect(shown()).not.toContain("Something went wrong. forbidden");
});
