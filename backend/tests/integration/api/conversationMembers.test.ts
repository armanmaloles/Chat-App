import type { Express } from "express";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loadApp, queryMocks } from "./fixtures";

describe("conversation members API", () => {
  let app: Express;

  beforeAll(async () => {
    app = await loadApp();
  });

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("lists members", async () => {
    const members = [{ userId: "api-test-user" }];
    queryMocks.getConversationMembers.mockResolvedValue(members);

    const response = await request(app).get(
      "/api/conversations/conversation-1/members",
    );

    expect(response.status).toBe(200);
    expect(response.body).toEqual(members);
  });

  it("adds a member", async () => {
    const member = { conversationId: "conversation-1", userId: "user-2" };
    queryMocks.addMemberToConversation.mockResolvedValue(member);
    queryMocks.getConversationById.mockResolvedValue({ isGroup: false });

    const response = await request(app)
      .post("/api/conversations/conversation-1/members")
      .send({ userId: "user-2" });

    expect(response.status).toBe(201);
    expect(response.body).toEqual(member);
    expect(queryMocks.addMemberToConversation).toHaveBeenCalledWith(member);
  });

  it("updates member settings", async () => {
    const member = { userId: "user-2", notificationsEnabled: false };
    queryMocks.updateConversationMemberSettings.mockResolvedValue(member);

    const response = await request(app)
      .put("/api/conversations/conversation-1/members/user-2/settings")
      .send({ notificationsEnabled: false });

    expect(response.status).toBe(200);
    expect(response.body).toEqual(member);
    expect(queryMocks.updateConversationMemberSettings).toHaveBeenCalledWith(
      "conversation-1",
      "user-2",
      { notificationsEnabled: false },
    );
  });

  it("removes a member", async () => {
    const member = { conversationId: "conversation-1", userId: "user-2" };
    queryMocks.getUserById.mockResolvedValue(undefined);
    queryMocks.removeMemberFromConversation.mockResolvedValue(member);
    queryMocks.getConversationById.mockResolvedValue({ isGroup: false });

    const response = await request(app).delete(
      "/api/conversations/conversation-1/members/user-2",
    );

    expect(response.status).toBe(200);
    expect(response.body).toEqual(member);
    expect(queryMocks.removeMemberFromConversation).toHaveBeenCalledWith(
      "conversation-1",
      "user-2",
    );
  });
});
