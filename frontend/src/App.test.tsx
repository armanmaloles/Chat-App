import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import App from "./App";
import { useServerConnection } from "./context/useServerConnection";

vi.mock("./pages/Landing", () => ({
  default: () => <h1>Welcome to Chat App</h1>,
}));

vi.mock("./context/useServerConnection", () => ({
  useServerConnection: vi.fn(),
}));

describe("App", () => {
  it.each([null, false])(
    "renders the landing page immediately when the server state is %s",
    async (isServerReachable) => {
      vi.mocked(useServerConnection).mockReturnValue({
        isServerReachable,
        checkConnection: vi.fn(),
      });

      render(
        <MemoryRouter initialEntries={["/"]}>
          <App />
        </MemoryRouter>,
      );

      expect(await screen.findByRole("heading", { name: "Welcome to Chat App" }))
        .toBeInTheDocument();
      expect(screen.queryByText("Checking connection...")).not.toBeInTheDocument();
    },
  );
});
