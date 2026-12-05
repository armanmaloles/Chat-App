import type { Express } from "express";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { loadApp } from "./fixtures";
import { db } from "../../../src/db";
import { conversationMembers, conversations, messages, users } from "../../../src/db/schema";

describe("messages API", () => {
  let app: Express;
  const conversationId = "123e4567-e89b-42d3-a456-426614174000";

  beforeAll(async () => {
    app = await loadApp();
  });

  it("returns structured validation errors for invalid bodies, params, and queries", async () => {
    const invalidBody = await request(app)
      .post("/api/conversations/not-a-uuid/messages")
      .send({ content: 3 });
    const invalidQuery = await request(app).get(
      `/api/conversations/${conversationId}/messages?after=invalid`,
    );
    const invalidAttachment = await request(app)
      .post(`/api/conversations/${conversationId}/messages`)
      .send({
        senderId: "api-test-user",
        attachments: [
          { dataUrl: "data:text/plain;base64,AA==", mimeType: "text/plain" },
        ],
      });

    expect(invalidBody.status).toBe(400);
    expect(invalidBody.body.error).toBe("Validation failed");
    expect(invalidBody.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "params.conversationId" }),
        expect.objectContaining({ path: "body.senderId" }),
        expect.objectContaining({ path: "body.content" }),
      ]),
    );
    expect(invalidQuery.status).toBe(400);
    expect(invalidQuery.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "query.after" })]),
    );
    expect(invalidAttachment.status).toBe(400);
    expect(invalidAttachment.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "body.attachments.0.mimeType" }),
      ]),
    );
  });

  it("creates a message", async () => {
    await db.insert(users).values({
      id: "api-test-user",
      email: "sender@example.com",
      name: "Sender",
    });
    const [conversation] = await db.insert(conversations).values({
      createdBy: "api-test-user",
      isGroup: false,
    }).returning();
    await db.insert(conversationMembers).values({
      conversationId: conversation.id,
      userId: "api-test-user",
    });

    const response = await request(app)
      .post(`/api/conversations/${conversation.id}/messages`)
      .send({ senderId: "api-test-user", content: "Hello" });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ content: "Hello" });
    const persisted = await db.query.messages.findMany();
    expect(persisted).toHaveLength(1);
    expect(persisted[0].content).toBe("Hello");
  });

  it("gets a message by ID", async () => {
    await db.insert(users).values({
      id: "api-test-user",
      email: "sender@example.com",
      name: "Sender",
    });
    const [conversation] = await db.insert(conversations).values({
      createdBy: "api-test-user",
      isGroup: false,
    }).returning();
    const [message] = await db.insert(messages).values({
      conversationId: conversation.id,
      senderId: "api-test-user",
      content: "Hello",
    }).returning();

    const response = await request(app).get(`/api/messages/${message.id}`);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: message.id, content: message.content });
  });

  it("lists conversation messages", async () => {
    await db.insert(users).values({
      id: "api-test-user",
      email: "sender@example.com",
      name: "Sender",
    });
    const [conversation] = await db.insert(conversations).values({
      createdBy: "api-test-user",
      isGroup: false,
    }).returning();
    await db.insert(messages).values({
      conversationId: conversation.id,
      senderId: "api-test-user",
      content: "Hello",
    });
    await db.insert(conversationMembers).values({
      conversationId: conversation.id,
      userId: "api-test-user",
    });

    const response = await request(app).get(
      `/api/conversations/${conversation.id}/messages`,
    );

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.pagination).toEqual(expect.objectContaining({
      limit: 20,
      hasMore: false,
      nextCursor: null,
    }));
  });

  it("deletes a message sent by the authenticated user", async () => {
    await db.insert(users).values({
      id: "api-test-user",
      email: "sender@example.com",
      name: "Test User",
    });
    const [conversation] = await db.insert(conversations).values({
      createdBy: "api-test-user",
      isGroup: false,
    }).returning();
    const [message] = await db.insert(messages).values({
      conversationId: conversation.id,
      senderId: "api-test-user",
      content: "Original",
    }).returning();

    const response = await request(app).delete(`/api/messages/${message.id}`);

    expect(response.status).toBe(200);
    expect(response.body.content).toContain('"deleted":true');
  });
});
