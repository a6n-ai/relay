import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Stepper } from "./steps";

afterEach(cleanup);

const steps = (over: Partial<Record<string, string | null>> = {}) => [
  { key: "a", label: "Content", blocked: over.a ?? null, content: <p>content body</p> },
  { key: "b", label: "Audience", blocked: over.b ?? null, content: <p>audience body</p> },
  { key: "c", label: "Review", blocked: over.c ?? null, content: <p>review body</p> },
];

function setup(step: string, props: Partial<Parameters<typeof Stepper>[0]> = {}, blocked: Partial<Record<string, string | null>> = {}) {
  const onStep = vi.fn();
  const onFinish = vi.fn().mockResolvedValue(undefined);
  render(<Stepper steps={steps(blocked)} step={step} onStep={onStep} finish={{ label: "Send now", onFinish }} {...props} />);
  return { onStep, onFinish };
}

describe("Stepper", () => {
  it("marks the current step and shows only its content", () => {
    setup("b");
    expect(screen.getByText("Audience").closest("[aria-current='step']")).toBeTruthy();
    expect(screen.getByText("audience body")).toBeTruthy();
    expect(screen.queryByText("content body")).toBeNull();
  });

  it("continues to the next step", async () => {
    const { onStep } = setup("a");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(onStep).toHaveBeenCalledWith("b"));
  });

  it("spins and cannot be pressed twice while the last step runs", async () => {
    const onFinish = vi.fn(() => new Promise<void>(() => {}));
    setup("c", { finish: { label: "Send now", onFinish } });
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Send now" });
    expect(button.querySelector("[data-slot='spinner']")).toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(button.getAttribute("aria-busy")).toBe("true"));
    expect(button.querySelector("[data-slot='spinner']")).toBeTruthy();
    expect(button.disabled).toBe(true);
  });

  it("shows why it is blocked and does not move", () => {
    const { onStep } = setup("a", {}, { a: "Add a subject line to continue." });
    expect(screen.getByText("Add a subject line to continue.")).toBeTruthy();
    const next = screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    fireEvent.click(next);
    expect(onStep).not.toHaveBeenCalled();
  });

  it("runs onBefore first and stays when it says no", async () => {
    const onBefore = vi.fn().mockResolvedValue(false);
    const { onStep } = setup("a", { onBefore });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(onBefore).toHaveBeenCalledWith("a", "b"));
    expect(onStep).not.toHaveBeenCalled();
  });

  it("shows why onBefore failed and stays", async () => {
    const onBefore = vi.fn().mockRejectedValue(new Error("Could not save"));
    const { onStep } = setup("a", { onBefore });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Could not save");
    expect(onStep).not.toHaveBeenCalled();
  });

  it("goes back without asking onBefore", () => {
    const onBefore = vi.fn();
    const { onStep } = setup("b", { onBefore });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onStep).toHaveBeenCalledWith("a");
    expect(onBefore).not.toHaveBeenCalled();
  });

  it("has no Back on the first step", () => {
    setup("a");
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("lets a reached step be opened from the nav, but not a later one", () => {
    const { onStep } = setup("b");
    fireEvent.click(screen.getByRole("button", { name: "Content" }));
    expect(onStep).toHaveBeenCalledWith("a");
    expect((screen.getByText("Review").closest("button") as HTMLButtonElement | null)?.disabled ?? true).toBe(true);
  });

  it("finishes on the last step and shows a refusal", async () => {
    const onFinish = vi.fn().mockRejectedValue(new Error("This campaign is not ready to send."));
    setup("c", {}, {});
    cleanup();
    render(<Stepper steps={steps()} step="c" onStep={vi.fn()} finish={{ label: "Send now", onFinish }} />);
    fireEvent.click(screen.getByRole("button", { name: "Send now" }));
    expect((await screen.findByRole("alert")).textContent).toBe("This campaign is not ready to send.");
  });

  it("blocks finishing with the finish reason", () => {
    render(<Stepper steps={steps()} step="c" onStep={vi.fn()} finish={{ label: "Send now", onFinish: vi.fn(), blocked: "Fix the problems first." }} />);
    expect(screen.getByText("Fix the problems first.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send now" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("renders extra actions beside the buttons", () => {
    setup("a", { actions: <button type="button">Save draft</button> });
    expect(screen.getByRole("button", { name: "Save draft" })).toBeTruthy();
  });
});
