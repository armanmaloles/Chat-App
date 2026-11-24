import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import NotificationsModal from "./NotificationsModal";

const notifications = [
  { conversationId: "1", conversationName: "Ada", unreadCount: 2, latestAt: new Date().toISOString(), isGroup: false, otherMemberName: "Ada" },
  { conversationId: "2", conversationName: "Design Team", unreadCount: 1, latestAt: new Date().toISOString(), isGroup: true },
];

describe("NotificationsModal", () => {
  it("renders notifications and handles refresh, close, and interaction", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onRefresh = vi.fn();
    const onConversationClick = vi.fn();
    render(<NotificationsModal notifications={notifications} loading={false} error={null} onClose={onClose} onRefresh={onRefresh} onConversationClick={onConversationClick} />);

    expect(screen.getByRole("dialog", { name: "Notifications" })).toBeInTheDocument();
    expect(screen.getByText("+2 new messages")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Refresh notifications" }));
    expect(onRefresh).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Close notifications" }));
    expect(onClose).toHaveBeenCalledOnce();
    await user.click(screen.getByText("Ada"));
    expect(onConversationClick).toHaveBeenCalledWith("1", false);
  });

  it("filters chats and groups", async () => {
    const user = userEvent.setup();
    render(<NotificationsModal notifications={notifications} loading={false} error={null} onClose={vi.fn()} onRefresh={vi.fn()} onConversationClick={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Groups" }));
    expect(screen.getByText("Design Team")).toBeInTheDocument();
    expect(screen.queryByText("Ada")).not.toBeInTheDocument();
  });

  it("renders loading, error, and empty states", () => {
    const { rerender } = render(<NotificationsModal notifications={[]} loading={true} error={null} onClose={vi.fn()} onRefresh={vi.fn()} onConversationClick={vi.fn()} />);
    expect(screen.getByText(/Loading notifications/)).toBeInTheDocument();
    rerender(<NotificationsModal notifications={[]} loading={false} error="Unable to load" onClose={vi.fn()} onRefresh={vi.fn()} onConversationClick={vi.fn()} />);
    expect(screen.getByText("Unable to load")).toBeInTheDocument();
    rerender(<NotificationsModal notifications={[]} loading={false} error={null} onClose={vi.fn()} onRefresh={vi.fn()} onConversationClick={vi.fn()} />);
    expect(screen.getByText("You're all caught up.")).toBeInTheDocument();
  });

  it("closes on Escape", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<NotificationsModal notifications={[]} loading={false} error={null} onClose={onClose} onRefresh={vi.fn()} onConversationClick={vi.fn()} />);
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });

  it("closes on outside mousedown", async () => {
    const onClose = vi.fn();
    render(<NotificationsModal notifications={[]} loading={false} error={null} onClose={onClose} onRefresh={vi.fn()} onConversationClick={vi.fn()} />);
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(onClose).toHaveBeenCalled();
  });

  it("filters direct chats and handles singular unread counts", async () => {
    const user = userEvent.setup();
    render(
      <NotificationsModal
        notifications={[{ conversationId: "1", conversationName: "Ada", unreadCount: 1, latestAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(), isGroup: false }]}
        loading={false}
        error={null}
        onClose={vi.fn()}
        onRefresh={vi.fn()}
        onConversationClick={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Chats" }));
    expect(screen.getByText("+1 new message")).toBeInTheDocument();
    expect(screen.getByText(/h ago|Just now/)).toBeInTheDocument();
  });
});
