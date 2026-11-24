import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Sidebar from "./Sidebar";
import { renderWithRouter } from "../test/test-utils";

describe("Sidebar", () => {
  it("renders navigation and marks active route", () => {
    renderWithRouter(<Sidebar collapsed={false} onToggle={vi.fn()} />, { route: "/app/groups" });
    expect(screen.getByRole("link", { name: /Chats/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Groups/i })).toHaveClass("active");
    expect(screen.getByRole("link", { name: /Settings/i })).toBeInTheDocument();
  });

  it("supports collapsed toggle and overlay close", async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    const onClose = vi.fn();
    const { rerender } = renderWithRouter(<Sidebar collapsed={false} onToggle={onToggle} />, { route: "/" });
    await user.click(screen.getByRole("button", { name: "Collapse" }));
    expect(onToggle).toHaveBeenCalledOnce();

    rerender(<Sidebar collapsed={false} onToggle={onToggle} onClose={onClose} isOverlay />);
    await user.click(screen.getByRole("button", { name: "Close menu" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("clears active group when navigating to chats", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    localStorage.setItem("chatApp:activeGroupId", "group-1");
    renderWithRouter(<Sidebar collapsed={false} onToggle={vi.fn()} onNavigate={onNavigate} />, { route: "/app/groups" });
    await user.click(screen.getByRole("link", { name: /Chats/i }));
    expect(localStorage.getItem("chatApp:activeGroupId")).toBeNull();
    expect(onNavigate).toHaveBeenCalledOnce();
  });
});
