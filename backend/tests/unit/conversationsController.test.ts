import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createConversationHandler,
  getConversationHandler,
  getUserConversationsHandler,
} from "../../src/controllers/conversationsController";
import {
  createConversation,
  getConversationById,
  getUserConversations,
  isUserConversationMember,
} from "../../src/db/queries";
import { isUserActive } from "../../src/controllers/usersController";

vi.mock("../../src/db/queries", () => ({
  createConversation: vi.fn(),
  getConversationById: vi.fn(),
  getUserConversations: vi.fn(),
  isUserConversationMember: vi.fn(),
}));

vi.mock("../../src/controllers/usersController", () => ({
  isUserActive: vi.fn(),
}));
vi.mock("../../src/config/redis", () => ({ redisClient: null }));

const createRequest = (overrides: Record<string, unknown> = {}) =>
  ({ params: {}, body: {}, ...overrides }) as unknown as Request;

const createResponse = () =>
  ({
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  }) as unknown as Response;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isUserConversationMember).mockResolvedValue(true);
});

describe("conversation handlers", () => {
  it("creates a conversation", async () => {
    const body = { name: "Team chat" };
    const conversation = { id: "conversation-1" };
    vi.mocked(createConversation).mockResolvedValue(conversation as never);
    const response = createResponse();

    await createConversationHandler(createRequest({ body }), response);

    expect(createConversation).toHaveBeenCalledWith(body);
    expect(response.status).toHaveBeenCalledWith(201);
    expect(response.json).toHaveBeenCalledWith(conversation);
  });

  it("returns an error when creating a conversation fails", async () => {
    vi.mocked(createConversation).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await createConversationHandler(createRequest(), response);

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      error: "Failed to create conversation",
    });
  });

  it("prevents a signed-in user from creating a conversation as someone else", async () => {
    const response = createResponse();

    await createConversationHandler(
      createRequest({
        auth: { userId: "user-1" },
        body: { createdBy: "user-2" },
      }),
      response,
    );

    expect(createConversation).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(403);
  });

  it("returns the requested conversation", async () => {
    const conversation = { id: "conversation-1" };
    vi.mocked(getConversationById).mockResolvedValue(conversation as never);
    const response = createResponse();

    await getConversationHandler(
      createRequest({
        params: { conversationId: ["conversation-1"] },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(getConversationById).toHaveBeenCalledWith("conversation-1");
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith(conversation);
  });

  it("requires authentication and conversation membership before reading details", async () => {
    const unauthorized = createResponse();
    await getConversationHandler(
      createRequest({ params: { conversationId: "conversation-1" } }),
      unauthorized,
    );
    expect(unauthorized.status).toHaveBeenCalledWith(401);

    vi.mocked(isUserConversationMember).mockResolvedValue(false);
    const forbidden = createResponse();
    await getConversationHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
      }),
      forbidden,
    );
    expect(forbidden.status).toHaveBeenCalledWith(403);
    expect(getConversationById).not.toHaveBeenCalled();
  });

  it("returns 404 when the conversation does not exist", async () => {
    vi.mocked(getConversationById).mockResolvedValue(undefined as never);
    const response = createResponse();

    await getConversationHandler(
      createRequest({
        params: { conversationId: "missing" },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.json).toHaveBeenCalledWith({
      error: "Conversation not found",
    });
  });

  it("returns an error when fetching a conversation fails", async () => {
    vi.mocked(getConversationById).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await getConversationHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      error: "Failed to fetch conversation",
    });
  });

  it("marks member users as online based on their active status", async () => {
    const rows = [
      {
        conversation: {
          id: "conversation-1",
          members: [
            { id: "member-1", user: { id: "active-user", name: "Active" } },
            { id: "member-2", user: { id: "idle-user", name: "Idle" } },
            { id: "member-3", user: null },
          ],
        },
      },
      { conversation: { id: "conversation-2" } },
    ];
    vi.mocked(getUserConversations).mockResolvedValue(rows as never);
    vi.mocked(isUserActive).mockImplementation(async (id) => id === "active-user");
    const response = createResponse();

    await getUserConversationsHandler(
      createRequest({
        params: { userId: ["user-1"] },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(getUserConversations).toHaveBeenCalledWith("user-1");
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith([
      {
        conversation: {
          id: "conversation-1",
          members: [
            {
              id: "member-1",
              user: { id: "active-user", name: "Active", isOnline: true, isActive: true },
            },
            {
              id: "member-2",
              user: { id: "idle-user", name: "Idle", isOnline: false, isActive: false },
            },
            { id: "member-3", user: null },
          ],
        },
      },
      { conversation: { id: "conversation-2" } },
    ]);
  });

  it("requires the authenticated user to request their own conversations", async () => {
    const unauthenticated = createResponse();
    await getUserConversationsHandler(
      createRequest({ params: { userId: "user-1" } }),
      unauthenticated,
    );
    expect(unauthenticated.status).toHaveBeenCalledWith(401);

    const forbidden = createResponse();
    await getUserConversationsHandler(
      createRequest({
        params: { userId: "user-2" },
        auth: { userId: "user-1" },
      }),
      forbidden,
    );
    expect(forbidden.status).toHaveBeenCalledWith(403);
    expect(getUserConversations).not.toHaveBeenCalled();
  });

  it("returns an error when fetching user conversations fails", async () => {
    vi.mocked(getUserConversations).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await getUserConversationsHandler(
      createRequest({
        params: { userId: "user-1" },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      error: "Failed to fetch conversations",
    });
  });
});
