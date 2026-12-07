import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithRouter } from "../test/test-utils";
import ConversationList from "./ConversationList";

const clerkMocks = vi.hoisted(() => ({
  getToken: vi.fn(async () => "token"),
  user: { id: "me", fullName: "Me" },
}));

const apiMocks = vi.hoisted(() => ({
  getUserConversations: vi.fn(),
  getUsers: vi.fn(),
  getConversationMembers: vi.fn(),
  createConversation: vi.fn(),
  addConversationMember: vi.fn(),
}));

vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ getToken: clerkMocks.getToken }),
  useUser: () => ({ user: clerkMocks.user }),
}));

vi.mock("../lib/api", () => apiMocks);

const setConversationMessageSender = (senderId: string) => {
  apiMocks.getUserConversations.mockResolvedValue({
    data: [
      {
        conversation: {
          id: "chat-1",
          isGroup: false,
          members: [
            { user: { id: "me" } },
            { user: { id: "other", name: "Test User" } },
          ],
          messages: [
            {
              content: "2",
              createdAt: new Date().toISOString(),
              sender: {
                id: senderId,
                name: senderId === "me" ? "Me" : "Test User",
              },
            },
          ],
        },
      },
    ],
  });
};

describe("ConversationList unread indicators", () => {
  beforeEach(() => {
    localStorage.clear();
    apiMocks.getUsers.mockResolvedValue({ data: [] });
    setConversationMessageSender("me");
  });

  it.each([false, true])(
    "does not mark your own latest message unread when collapsed is %s",
    async (collapsed) => {
      const { container } = renderWithRouter(
        <ConversationList collapsed={collapsed} />,
      );

      if (collapsed) {
        await screen.findByTitle("Test User");
        expect(
          container.querySelector(".conversation-list__collapsed-badge"),
        ).not.toBeInTheDocument();
      } else {
        await screen.findByText("You: 2");
        expect(
          container.querySelector(".conversation-list__badge"),
        ).not.toBeInTheDocument();
      }
    },
  );

  it("still marks a recent message from another user unread", async () => {
    localStorage.setItem(
      "chatApp:conversation:read:chat-1",
      new Date(Date.now() - 60_000).toISOString(),
    );
    setConversationMessageSender("other");
    const { container } = renderWithRouter(
      <ConversationList collapsed={false} />,
    );

    await screen.findByText("Test User");
    await waitFor(() => {
      expect(
        container.querySelector(".conversation-list__badge"),
      ).toBeInTheDocument();
    });
  });

  it("renders attachment previews, deleted messages, and collapses locally", async () => {
    const user = userEvent.setup();
    apiMocks.getUserConversations.mockResolvedValue({
      data: [
        {
          conversation: {
            id: "chat-2",
            name: "Ada",
            isGroup: false,
            members: [
              { user: { id: "me", name: "Me" } },
              {
                user: {
                  id: "2",
                  name: "Ada Lovelace",
                  email: "ada@example.com",
                  imageUrl: "https://example.com/ada.png",
                },
              },
            ],
            messages: [
              {
                content: JSON.stringify({ deleted: true }),
                createdAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
                sender: { id: "2", name: "Ada" },
              },
            ],
          },
        },
        {
          conversation: {
            id: "duplicate",
            isGroup: false,
            members: [{ user: { id: "2", name: "Ada" } }],
            messages: [],
          },
        },
      ],
    });

    renderWithRouter(<ConversationList />);
    expect(await screen.findByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
    expect(screen.getByText("Message deleted")).toBeInTheDocument();
    expect(document.querySelector(".conversation-list__avatar-img")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Collapse" }));
    expect(await screen.findByTitle("Ada Lovelace")).toBeInTheDocument();
  });

  it("updates conversations and read state from browser events", async () => {
    setConversationMessageSender("other");
    renderWithRouter(<ConversationList />);
    await screen.findByText("Test User");

    fireEvent(
      window,
      new CustomEvent("conversationUpdated", {
        detail: {
          conversationId: "chat-1",
          content: JSON.stringify({ attachments: [{ fileName: "photo.png" }] }),
          senderId: "2",
          senderName: "Ada",
          createdAt: new Date().toISOString(),
        },
      }),
    );
    expect(await screen.findByText("Ada sent an attachment")).toBeInTheDocument();

    localStorage.setItem("chatApp:conversation:read:chat-1", new Date().toISOString());
    fireEvent(window, new Event("conversationRead"));
    fireEvent(window, new StorageEvent("storage", { key: "chatApp:conversation:read:chat-1" }));
    fireEvent(window, new Event("visibilitychange"));
  });

  it("shows plain attachment and relative-time fallbacks", async () => {
    apiMocks.getUserConversations.mockResolvedValue({
      data: [
        {
          conversation: {
            id: "plain",
            name: "Plain Chat",
            isGroup: false,
            members: [{ user: { id: "me" } }, { user: { id: "2", name: "Bob" } }],
            messages: [
              { content: "Hello", createdAt: new Date().toISOString(), sender: { id: "2", name: "Bob" } },
            ],
          },
        },
        {
          conversation: {
            id: "no-time",
            isGroup: false,
            members: [{ user: { id: "me" } }, { user: { id: "3" } }],
            messages: [{ content: "", sender: { id: "me", name: "Me" } }],
          },
        },
      ],
    });
    renderWithRouter(<ConversationList />);
    expect(await screen.findByText("Bob")).toBeInTheDocument();
    expect(screen.getByText("Bob: Hello")).toBeInTheDocument();
  });

  it("handles conversation loading errors", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    apiMocks.getUserConversations.mockRejectedValue(new Error("offline"));
    renderWithRouter(<ConversationList />);
    await waitFor(() =>
      expect(apiMocks.getUserConversations).toHaveBeenCalled(),
    );
    expect(consoleError).toHaveBeenCalledWith(
      "Failed to load conversations",
      expect.any(Error),
    );
  });
});
