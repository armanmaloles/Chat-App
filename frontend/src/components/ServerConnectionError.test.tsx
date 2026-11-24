import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ServerConnectionError from "./ServerConnectionError";

describe("ServerConnectionError", () => {
  it("displays connection error information", () => {
    render(<ServerConnectionError onRetry={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Server Error" })).toBeInTheDocument();
    expect(screen.getByText(/Unable to reach the server/)).toBeInTheDocument();
  });

  it("executes retry callback", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<ServerConnectionError onRetry={onRetry} />);
    await user.click(screen.getByRole("button", { name: "Retry Connection" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
