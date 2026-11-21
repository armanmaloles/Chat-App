import type { Express } from "express";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loadApp, queryMocks } from "./fixtures";

describe("conversations API", () => {
  let app: Express;

  beforeAll(async () => {
    app = await loadApp();
  });

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("creates a conversation", async () => {
    const body = { name: "Integration Test" };
    const conversation = { id: "conversation-1", ...body };
    queryMocks.createConversation.mockResolvedValue(conversation);

    const response = await request(app).post("/api/conversations").send(body);

    expect(response.status).toBe(201);
    expect(response.body).toEqual(conversation);
    expect(queryMocks.createConversation).toHaveBeenCalledWith(body);
  });

  it("gets a conversation by ID", async () => {
    const conversation = { id: "conversation-1" };
    queryMocks.getConversationById.mockResolvedValue(conversation);

    const response = await request(app).get("/api/conversations/conversation-1");

    expect(response.status).toBe(200);
    expect(response.body).toEqual(conversation);
  });

  it("lists a user's conversations", async () => {
    queryMocks.getUserConversations.mockResolvedValue([]);

    const response = await request(app).get("/api/users/api-test-user/conversations");

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
    expect(queryMocks.getUserConversations).toHaveBeenCalledWith("api-test-user");
  });
});
