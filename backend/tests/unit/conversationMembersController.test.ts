import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addMemberHandler,
  getConversationMembersHandler,
  removeMemberHandler,
  updateConversationMemberSettingsHandler,
} from "../../src/controllers/conversationMembersController";
import {
  addMemberToConversation,
  getConversationById,
  getConversationMembers,
  getUserById,
  removeMemberFromConversation,
  sendMessage,
  updateConversationMemberSettings,
} from "../../src/db/queries";
import { invalidateConversationCaches } from "../../src/services/cache";

vi.mock("../../src/db/queries", () => ({
  addMemberToConversation: vi.fn(),
  getConversationById: vi.fn(),
  getConversationMembers: vi.fn(),
  getUserById: vi.fn(),
  removeMemberFromConversation: vi.fn(),
  sendMessage: vi.fn(),
  updateConversationMemberSettings: vi.fn(),
}));
vi.mock("../../src/config/redis", () => ({ redisClient: null }));
vi.mock("../../src/services/cache", () => ({
  invalidateConversationCaches: vi.fn(),
}));

const createRequest = (overrides: Record<string, unknown> = {}) =>
  ({ params: {}, body: {}, ...overrides }) as unknown as Request;

const createResponse = () =>
  ({
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  }) as unknown as Response;

beforeEach(() => {
  vi.resetAllMocks();
});

describe("conversation member handlers", () => {
  it("returns conversation members", async () => {
    const members = [{ userId: "user-1" }];
    vi.mocked(getConversationMembers).mockResolvedValue(members as never);
    const response = createResponse();

    await getConversationMembersHandler(
      createRequest({ params: { conversationId: ["conversation-1"] } }),
      response,
    );

    expect(getConversationMembers).toHaveBeenCalledWith("conversation-1");
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith(members);
  });

  it("reports member lookup failures", async () => {
    vi.mocked(getConversationMembers).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await getConversationMembersHandler(
      createRequest({ params: { conversationId: "conversation-1" } }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({ error: "Failed to fetch members" });
  });

  it("adds a member without sending a group notification to direct conversations", async () => {
    const member = { userId: "user-2" };
    vi.mocked(addMemberToConversation).mockResolvedValue(member as never);
    vi.mocked(getConversationById).mockResolvedValue({ isGroup: false } as never);
    const response = createResponse();

    await addMemberHandler(
      createRequest({
        params: { conversationId: ["conversation-1"] },
        body: { userId: "user-2" },
      }),
      response,
    );

    expect(addMemberToConversation).toHaveBeenCalledWith({
      conversationId: "conversation-1",
      userId: "user-2",
    });
    expect(sendMessage).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(201);
    expect(response.json).toHaveBeenCalledWith(member);
  });

  it("sends a system message when adding a named member to a group", async () => {
    const member = { userId: "user-2" };
    vi.mocked(addMemberToConversation).mockResolvedValue(member as never);
    vi.mocked(getConversationById).mockResolvedValue({ isGroup: true } as never);
    vi.mocked(getUserById).mockResolvedValue({ name: "Sam" } as never);
    const response = createResponse();

    await addMemberHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        body: { userId: "user-2" },
      }),
      response,
    );

    expect(sendMessage).toHaveBeenCalledWith({
      conversationId: "conversation-1",
      senderId: "user-2",
      content: "Sam joined the group",
    });
    expect(response.status).toHaveBeenCalledWith(201);
  });

  it("continues adding a member if the user lookup fails", async () => {
    vi.mocked(addMemberToConversation).mockResolvedValue({ userId: "user-2" } as never);
    vi.mocked(getConversationById).mockResolvedValue({ isGroup: true } as never);
    vi.mocked(getUserById).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await addMemberHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        body: { userId: "user-2" },
      }),
      response,
    );

    expect(sendMessage).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(201);
  });

  it("falls back to cache invalidation when loading members fails", async () => {
    vi.mocked(addMemberToConversation).mockResolvedValue({ userId: "user-2" } as never);
    vi.mocked(getConversationById).mockResolvedValue({ isGroup: false } as never);
    vi.mocked(getConversationMembers).mockRejectedValue(new Error("database down"));
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const response = createResponse();

    await addMemberHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        body: { userId: "user-2" },
      }),
      response,
    );

    expect(invalidateConversationCaches).toHaveBeenCalledWith(
      "conversation-1",
      ["user-2"],
    );
    expect(consoleError).toHaveBeenCalledWith(
      "Failed to load members for cache invalidation:",
      expect.objectContaining({ message: "database down" }),
    );
    expect(response.status).toHaveBeenCalledWith(201);
  });

  it("does not send a group notification when the added user has no name", async () => {
    vi.mocked(addMemberToConversation).mockResolvedValue({ userId: "user-2" } as never);
    vi.mocked(getConversationById).mockResolvedValue({ isGroup: true } as never);
    vi.mocked(getUserById).mockResolvedValue({ name: "" } as never);

    await addMemberHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        body: { userId: "user-2" },
      }),
      createResponse(),
    );

    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("does not fail a member addition when the system message fails", async () => {
    vi.mocked(addMemberToConversation).mockResolvedValue({ userId: "user-2" } as never);
    vi.mocked(getConversationById).mockResolvedValue({ isGroup: true } as never);
    vi.mocked(getUserById).mockResolvedValue({ name: "Sam" } as never);
    vi.mocked(sendMessage).mockRejectedValue(new Error("message insert failed"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await addMemberHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        body: { userId: "user-2" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(201);
  });

  it("reports failures when adding a member", async () => {
    vi.mocked(addMemberToConversation).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await addMemberHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        body: { userId: "user-2" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({ error: "Failed to add member" });
  });

  it("returns 404 when the requested membership does not exist", async () => {
    vi.mocked(getUserById).mockResolvedValue(undefined as never);
    vi.mocked(removeMemberFromConversation).mockResolvedValue(undefined as never);
    const response = createResponse();

    await removeMemberHandler(
      createRequest({
        params: { conversationId: ["conversation-1"], userId: "user-2" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.json).toHaveBeenCalledWith({ error: "Membership not found" });
  });

  it("sends a system message when removing a named member from a group", async () => {
    const member = { userId: "user-2" };
    vi.mocked(getUserById).mockResolvedValue({ name: "Sam" } as never);
    vi.mocked(removeMemberFromConversation).mockResolvedValue(member as never);
    vi.mocked(getConversationById).mockResolvedValue({ isGroup: true } as never);
    const response = createResponse();

    await removeMemberHandler(
      createRequest({
        params: { conversationId: "conversation-1", userId: "user-2" },
      }),
      response,
    );

    expect(sendMessage).toHaveBeenCalledWith({
      conversationId: "conversation-1",
      senderId: "user-2",
      content: "Sam left the group",
    });
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith(member);
  });

  it("continues removing a member when loading user info fails", async () => {
    vi.mocked(getUserById).mockRejectedValue(new Error("database down"));
    vi.mocked(removeMemberFromConversation).mockResolvedValue({ userId: "user-2" } as never);
    vi.mocked(getConversationById).mockResolvedValue({ isGroup: false } as never);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await removeMemberHandler(
      createRequest({
        params: { conversationId: "conversation-1", userId: ["user-2"] },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(200);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("does not fail a member removal when the system message fails", async () => {
    vi.mocked(getUserById).mockResolvedValue({ name: "Sam" } as never);
    vi.mocked(removeMemberFromConversation).mockResolvedValue({ userId: "user-2" } as never);
    vi.mocked(getConversationById).mockResolvedValue({ isGroup: true } as never);
    vi.mocked(sendMessage).mockRejectedValue(new Error("message insert failed"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await removeMemberHandler(
      createRequest({
        params: { conversationId: "conversation-1", userId: "user-2" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(200);
  });

  it("reports failures when removing a member", async () => {
    vi.mocked(removeMemberFromConversation).mockRejectedValue(
      new Error("database down"),
    );
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await removeMemberHandler(
      createRequest({
        params: { conversationId: "conversation-1", userId: "user-2" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({ error: "Failed to remove member" });
  });

  it("updates member settings", async () => {
    const member = { userId: "user-2", notificationsEnabled: false };
    vi.mocked(updateConversationMemberSettings).mockResolvedValue(member as never);
    const response = createResponse();

    await updateConversationMemberSettingsHandler(
      createRequest({
        params: { conversationId: ["conversation-1"], userId: ["user-2"] },
        body: { notificationsEnabled: false },
      }),
      response,
    );

    expect(updateConversationMemberSettings).toHaveBeenCalledWith(
      "conversation-1",
      "user-2",
      { notificationsEnabled: false },
    );
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith(member);
  });

  it("returns 404 when settings are requested for a missing membership", async () => {
    vi.mocked(updateConversationMemberSettings).mockResolvedValue(undefined as never);
    const response = createResponse();

    await updateConversationMemberSettingsHandler(
      createRequest({
        params: { conversationId: "conversation-1", userId: "user-2" },
        body: { notificationsEnabled: true },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.json).toHaveBeenCalledWith({ error: "Membership not found" });
  });

  it("reports failures when updating member settings", async () => {
    vi.mocked(updateConversationMemberSettings).mockRejectedValue(
      new Error("database down"),
    );
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await updateConversationMemberSettingsHandler(
      createRequest({
        params: { conversationId: "conversation-1", userId: "user-2" },
        body: { notificationsEnabled: false },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      error: "Failed to update settings",
    });
  });
});
