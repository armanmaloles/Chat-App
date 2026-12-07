import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import ChatLayout from "../ChatLayout";
import { renderWithRouter } from "../../test/test-utils";
import userEvent from "@testing-library/user-event";
import { waitFor } from "@testing-library/react";

const socketMocks = vi.hoisted(() => ({
  handlers: {} as Record<string, (...args: unknown[]) => void>,
  socket: {
    on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      socketMocks.handlers[event] = handler;
    }),
    emit: vi.fn(),
    disconnect: vi.fn(),
  },
}));

const clerkMocks = vi.hoisted(() => ({
  isSignedIn: true,
  isLoaded: true,
}));

const apiMocks = vi.hoisted(() => ({
  getUserConversations: vi.fn(async () => ({ data: [] as unknown[] })),
  getConversationMessages: vi.fn(async () => ({
    data: [] as unknown[] | {
      success: boolean;
      data: unknown[];
      pagination: { limit: number; hasMore: boolean; nextCursor: string | null };
    },
  })),
  heartbeatUser: vi.fn(),
  clearHeartbeatUser: vi.fn(),
  getUser: vi.fn(async () => ({ data: { activeStatusEnabled: true } })),
}));

vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({
    isSignedIn: clerkMocks.isSignedIn,
    isLoaded: clerkMocks.isLoaded,
    getToken: vi.fn(async () => "token"),
  }),
  useUser: () => ({ user: { id: "me", imageUrl: null } }),
}));

vi.mock("../../lib/api", () => ({
  ...apiMocks,
}));

vi.mock("socket.io-client", () => ({
  io: vi.fn(() => socketMocks.socket),
}));

vi.mock("../../pages/ConversationList", () => ({
  default: () => <div>Conversation list</div>,
}));
vi.mock("../../pages/Groups", () => ({
  default: () => <div>Groups page</div>,
}));
vi.mock("../../pages/Notifications", () => ({
  default: () => <div>Notifications page</div>,
}));
vi.mock("../../pages/Settings", () => ({
  default: () => <div>Settings page</div>,
}));

describe("ChatLayout", () => {
  beforeEach(() => {
    clerkMocks.isSignedIn = true;
    clerkMocks.isLoaded = true;
    Object.defineProperty(window, "innerWidth", { value: 1024, writable: true });
    localStorage.clear();
    socketMocks.handlers = {};
    socketMocks.socket.on.mockClear();
    socketMocks.socket.emit.mockClear();
    socketMocks.socket.disconnect.mockClear();
    apiMocks.getUserConversations.mockReset();
    apiMocks.getUserConversations.mockResolvedValue({ data: [] });
    apiMocks.getConversationMessages.mockReset();
    apiMocks.getConversationMessages.mockResolvedValue({ data: [] });
    apiMocks.heartbeatUser.mockReset();
    apiMocks.heartbeatUser.mockResolvedValue({});
    apiMocks.clearHeartbeatUser.mockReset();
    apiMocks.clearHeartbeatUser.mockResolvedValue({});
    apiMocks.getUser.mockReset();
    apiMocks.getUser.mockResolvedValue({ data: { activeStatusEnabled: true } });
  });

  it("renders the navigation shell and placeholder", () => {
    renderWithRouter(<ChatLayout />, { route: "/app/conversations" });
    expect(screen.getByRole("button", { name: "Open menu" })).toBeInTheDocument();
    expect(screen.getByText("Conversation list")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Select a conversation" })).toBeInTheDocument();
  });

  it("renders groups and supports collapsed sidebar controls", async () => {
    const user = userEvent.setup();
    localStorage.setItem("chatApp:sidebarCollapsed", "1");
    renderWithRouter(<ChatLayout />, { route: "/app/groups" });
    expect(screen.getByText("Groups page")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Open menu" }));
    expect(screen.getByRole("button", { name: "Close menu" })).toBeInTheDocument();
  });

  it("renders settings without the chat placeholder", () => {
    renderWithRouter(<ChatLayout />, { route: "/app/settings" });
    expect(screen.getByText("Settings page")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Select a conversation" })).not.toBeInTheDocument();
  });

  it("supports conversation collapse and status preference events", async () => {
    renderWithRouter(<ChatLayout />, { route: "/app/conversations" });
    window.dispatchEvent(new Event("toggleConversationList"));
    window.dispatchEvent(new CustomEvent("activeStatusPreferenceChanged", { detail: { enabled: false } }));
    window.dispatchEvent(new Event("resize"));
    await waitFor(() => expect(apiMocks.clearHeartbeatUser).not.toHaveBeenCalled());
  });

  it("loads and opens notifications", async () => {
    apiMocks.getUserConversations.mockResolvedValue({
      data: [{
        conversation: { id: "chat-1", name: "Ada", isGroup: false, members: [{ user: { id: "me", name: "Me" } }, { user: { id: "2", name: "Ada" } }] },
        notificationsEnabled: true,
      }],
    });
    apiMocks.getConversationMessages.mockResolvedValue({
      data: {
        success: true,
        data: [{
          content: "Hello",
          createdAt: "2026-12-03T11:00:00.000Z",
          sender: { id: "2", name: "Ada" },
        }],
        pagination: { limit: 20, hasMore: false, nextCursor: null },
      },
    });
    const user = userEvent.setup();
    renderWithRouter(<ChatLayout />, { route: "/app/conversations" });
    await user.click(screen.getByRole("button", { name: "Notifications" }));
    expect(screen.getByRole("dialog", { name: "Notifications" })).toBeInTheDocument();
    expect(await screen.findByText("+1 new message")).toBeInTheDocument();
  });

  it("handles notification socket message events", async () => {
    apiMocks.getUserConversations.mockResolvedValue({ data: [] });
    renderWithRouter(<ChatLayout />, { route: "/app/conversations" });
    await waitFor(() => expect(socketMocks.socket.on).toHaveBeenCalled());
    const handler = socketMocks.handlers["message.created"];
    if (handler) {
      await handler({
        sender: { id: "2", name: "Ada" },
        conversation: { id: "chat-1", name: "Ada" },
        content: "Hello",
      });
    }
  });

  it("supports mobile chat routing and back navigation", async () => {
    Object.defineProperty(window, "innerWidth", { value: 500, writable: true });
    const user = userEvent.setup();
    renderWithRouter(<ChatLayout />, { route: "/app/chat/chat-1" });
    await user.click(screen.getByRole("button", { name: "Back to list" }));
    expect(screen.getByText("Conversation list")).toBeInTheDocument();
  });

  it("loads the active status preference and clear heartbeat when disabled", async () => {
    localStorage.setItem("chatApp:activeStatusEnabled", "0");
    apiMocks.getUser.mockResolvedValue({ data: { activeStatusEnabled: false } });
    renderWithRouter(<ChatLayout />, { route: "/app/conversations" });
    await waitFor(() =>
      expect(apiMocks.clearHeartbeatUser).toHaveBeenCalledWith("token"),
    );
  });

  it("handles heartbeat and active-status API failures", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    apiMocks.getUser.mockRejectedValue(new Error("status offline"));
    apiMocks.heartbeatUser.mockRejectedValue(new Error("heartbeat offline"));
    renderWithRouter(<ChatLayout />, { route: "/app/conversations" });
    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(
        "Failed to load active status preference",
        expect.any(Error),
      ),
    );
  });

  it("joins notification rooms and handles socket connect and incoming events", async () => {
    apiMocks.getUserConversations.mockResolvedValue({
      data: [
        {
          conversation: {
            id: "chat-1",
            isGroup: false,
            name: "Ada",
            members: [{ user: { id: "me" } }, { user: { id: "2", name: "Ada" } }],
          },
          notificationsEnabled: true,
        },
      ],
    });
    apiMocks.getConversationMessages.mockResolvedValue({
      data: [{
        content: "Hello",
        createdAt: new Date().toISOString(),
        sender: { id: "2", name: "Ada" },
      }],
    });
    renderWithRouter(<ChatLayout />, { route: "/app/conversations" });
    await waitFor(() => expect(socketMocks.socket.on).toHaveBeenCalled());

    socketMocks.handlers["connect"]?.();
    await socketMocks.handlers["message.created"]?.({
      sender: { id: "2", name: "Ada" },
      conversation: { id: "chat-1", name: "Ada" },
      content: JSON.stringify({ deleted: true }),
    });
    expect(socketMocks.socket.emit).toHaveBeenCalledWith("join", "chat-1");
  });

  it("navigates to a private chat from the notification modal", async () => {
    apiMocks.getUserConversations.mockResolvedValue({
      data: [{
        conversation: {
          id: "chat-1",
          isGroup: false,
          name: "Ada",
          members: [{ user: { id: "me" } }, { user: { id: "2", name: "Ada" } }],
        },
        notificationsEnabled: true,
      }],
    });
    apiMocks.getConversationMessages.mockResolvedValue({
      data: [{
        content: "Hello",
        createdAt: new Date().toISOString(),
        sender: { id: "2", name: "Ada" },
      }],
    });
    const user = userEvent.setup();
    renderWithRouter(<ChatLayout />, { route: "/app/conversations" });
    await user.click(await screen.findByRole("button", { name: "Notifications" }));
    await user.click(await screen.findByText("Ada"));
  });
});
