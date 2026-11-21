import type { Express } from "express";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loadApp, queryMocks } from "./fixtures";

describe("messages API", () => {
  let app: Express;

  beforeAll(async () => {
    app = await loadApp();
  });

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("creates a message", async () => {
    const message = { id: "message-1", content: "Hello" };
    queryMocks.sendMessage.mockResolvedValue(message);
    queryMocks.getMessageById.mockResolvedValue(undefined);

    const response = await request(app)
      .post("/api/conversations/conversation-1/messages")
      .send({ senderId: "api-test-user", content: "Hello" });

    expect(response.status).toBe(201);
    expect(response.body).toEqual(message);
    expect(queryMocks.sendMessage).toHaveBeenCalledWith({
      conversationId: "conversation-1",
      senderId: "api-test-user",
      content: "Hello",
    });
  });

  it("gets a message by ID", async () => {
    const message = { id: "message-1", content: "Hello" };
    queryMocks.getMessageById.mockResolvedValue(message);

    const response = await request(app).get("/api/messages/message-1");

    expect(response.status).toBe(200);
    expect(response.body).toEqual(message);
  });

  it("lists conversation messages", async () => {
    const messages = [{ id: "message-1", content: "Hello" }];
    queryMocks.getConversationMessages.mockResolvedValue(messages);

    const response = await request(app).get(
      "/api/conversations/conversation-1/messages",
    );

    expect(response.status).toBe(200);
    expect(response.body).toEqual(messages);
    expect(queryMocks.getConversationMessages).toHaveBeenCalledWith(
      "conversation-1",
      undefined,
    );
  });

  it("deletes a message sent by the authenticated user", async () => {
    const message = { id: "message-1", content: "deleted" };
    queryMocks.getMessageById.mockResolvedValue({
      senderId: "api-test-user",
      sender: { name: "Test User" },
    });
    queryMocks.deleteMessage.mockResolvedValue(message);

    const response = await request(app).delete("/api/messages/message-1");

    expect(response.status).toBe(200);
    expect(response.body).toEqual(message);
    expect(queryMocks.deleteMessage).toHaveBeenCalledWith(
      "message-1",
      JSON.stringify({
        deleted: true,
        deletedById: "api-test-user",
        deletedByName: "Test User",
      }),
    );
  });
});
