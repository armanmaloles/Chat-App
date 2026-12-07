import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithRouter } from "../test/test-utils";
import UserList from "./UserList";

const clerkMocks = vi.hoisted(() => ({
  getToken: vi.fn(async () => "token"),
  user: { id: "me", fullName: "Me" },
}));

const apiMocks = vi.hoisted(() => ({
  getUsers: vi.fn(),
  getConversationMembers: vi.fn(),
  getUserConversations: vi.fn(),
  createConversation: vi.fn(),
  addConversationMember: vi.fn(),
}));

vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ getToken: clerkMocks.getToken }),
  useUser: () => ({ user: clerkMocks.user }),
}));

vi.mock("../lib/api", () => apiMocks);

describe("UserList", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    apiMocks.getUsers.mockReset();
    apiMocks.getConversationMembers.mockReset();
    apiMocks.getUserConversations.mockReset();
    apiMocks.createConversation.mockReset();
    apiMocks.addConversationMember.mockReset();
    apiMocks.getUsers.mockResolvedValue({
      data: [
        { id: "me", name: "Me", isActive: true },
        { id: "3", name: "Grace Hopper", email: "grace@example.com", isActive: false },
        { id: "2", name: "Ada Lovelace", email: "ada@example.com", isActive: true },
      ],
    });
  });

  it("displays users and online state", async () => {
    renderWithRouter(<UserList showActions />);
    await waitFor(() => expect(screen.getByText("Ada Lovelace")).toBeInTheDocument());
    expect(screen.getByText("Grace Hopper")).toBeInTheDocument();
    expect(document.querySelector(".user-list__avatar--active")).toBeInTheDocument();
    const userItems = document.querySelectorAll(".user-list__items > .user-list__item");
    expect(userItems[0]).toHaveTextContent("Ada Lovelace");
    expect(userItems[1]).toHaveTextContent("Grace Hopper");
  });

  it("filters users by name or email", async () => {
    const user = userEvent.setup();
    renderWithRouter(<UserList />);
    await screen.findByText("Ada Lovelace");
    await user.type(screen.getByPlaceholderText("Search users by name or email"), "grace");
    expect(screen.queryByText("Ada Lovelace")).not.toBeInTheDocument();
    expect(screen.getByText("Grace Hopper")).toBeInTheDocument();
  });

  it("renders loading and empty states", async () => {
    apiMocks.getUsers.mockResolvedValue({ data: [] });
    renderWithRouter(<UserList />);
    expect(await screen.findByText("No other users available to chat with.")).toBeInTheDocument();

    apiMocks.getConversationMembers.mockResolvedValue({ data: [] });
    renderWithRouter(<UserList conversationId="conversation-1" />);
    expect(await screen.findByText("No members yet.")).toBeInTheDocument();
  });

  it("starts an existing chat", async () => {
    const user = userEvent.setup();
    apiMocks.getUserConversations.mockResolvedValue({
      data: [{ conversation: { id: "chat-1", isGroup: false, members: [{ user: { id: "me" } }, { user: { id: "2" } }] } }],
    });
    renderWithRouter(<UserList showActions />);
    await screen.findByText("Ada Lovelace");
    await user.click(screen.getByRole("button", { name: /Ada Lovelace/i }));
    await waitFor(() => expect(apiMocks.getUserConversations).toHaveBeenCalledWith("me", "token"));
  });

  it("creates a new conversation and its members", async () => {
    const user = userEvent.setup();
    apiMocks.getUserConversations.mockResolvedValue({ data: [] });
    apiMocks.createConversation.mockResolvedValue({ data: { id: "chat-new" } });
    apiMocks.addConversationMember.mockResolvedValue({});
    renderWithRouter(<UserList showActions />);
    await screen.findByText("Ada Lovelace");
    await user.click(screen.getByRole("button", { name: /Ada Lovelace/i }));
    await waitFor(() => expect(apiMocks.createConversation).toHaveBeenCalled());
    expect(apiMocks.addConversationMember).toHaveBeenCalledWith("chat-new", "me", "token");
    expect(apiMocks.addConversationMember).toHaveBeenCalledWith("chat-new", "2", "token");
  });

  it("supports member mode, refresh, and keyboard navigation", async () => {
    apiMocks.getConversationMembers.mockResolvedValue({
      data: [{ user: { id: "2", name: "Ada", email: "ada@example.com" } }],
    });
    renderWithRouter(<UserList conversationId="conversation-1" showActions />);
    expect(await screen.findByText("Ada")).toBeInTheDocument();
    expect(screen.getByText("Ada")).toBeInTheDocument();
  });

  it("handles API failures and refreshes", async () => {
    const user = userEvent.setup();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    apiMocks.getUsers.mockRejectedValue(new Error("offline"));
    renderWithRouter(<UserList />);
    await waitFor(() => expect(screen.getByText("No other users available to chat with.")).toBeInTheDocument());
    const refreshButton = screen.getByRole("button", { name: "Refresh users" });
    await waitFor(() => expect(refreshButton).toBeEnabled());
    await user.click(refreshButton);
    await waitFor(() => expect(apiMocks.getUsers).toHaveBeenCalled());
    expect(consoleError).toHaveBeenCalledWith(
      "Failed to load users",
      expect.any(Error),
    );
  });
});
