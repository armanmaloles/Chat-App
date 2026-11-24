import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ServerConnectionProvider } from "../ServerConnectionContext";
import { useServerConnection } from "../useServerConnection";
import { getHealth } from "../../lib/api";

vi.mock("../../lib/api", () => ({
  getHealth: vi.fn(),
}));

const Consumer = () => {
  const { isServerReachable, checkConnection } = useServerConnection();
  return (
    <div>
      <span>{isServerReachable === null ? "checking" : String(isServerReachable)}</span>
      <button onClick={() => void checkConnection()}>Retry</button>
    </div>
  );
};

describe("ServerConnectionProvider", () => {
  it("provides initial and successful connection state", async () => {
    vi.mocked(getHealth).mockResolvedValue({} as never);
    render(<ServerConnectionProvider><Consumer /></ServerConnectionProvider>);
    expect(screen.getByText("checking")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("true")).toBeInTheDocument());
  });

  it("updates connection state after a failed retry", async () => {
    vi.mocked(getHealth).mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    render(<ServerConnectionProvider><Consumer /></ServerConnectionProvider>);
    await waitFor(() => expect(screen.getByText("false")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Retry" }));
  });

  it("throws outside the provider", () => {
    const Outside = () => {
      useServerConnection();
      return null;
    };
    expect(() => render(<Outside />)).toThrow(
      "useServerConnection must be used within ServerConnectionProvider",
    );
  });
});
