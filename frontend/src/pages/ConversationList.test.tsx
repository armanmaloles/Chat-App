import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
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
});
