import type { Express } from "express";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { loadApp } from "./fixtures";
import { db } from "../../../src/db";
import {
  conversationMembers,
  conversations,
  users,
} from "../../../src/db/schema";

describe("typing API", () => {
  let app: Express;
  const conversationId = "123e4567-e89b-42d3-a456-426614174000";

  beforeAll(async () => {
    app = await loadApp();
  });

  it("rejects invalid typing payloads and route identifiers", async () => {
    const invalidBody = await request(app)
      .post(`/api/conversations/${conversationId}/typing`)
      .send({ isTyping: "yes" });
    const invalidParams = await request(app).get(
      "/api/conversations/not-a-uuid/typing",
    );

    expect(invalidBody.status).toBe(400);
    expect(invalidBody.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "body.isTyping" })]),
    );
    expect(invalidParams.status).toBe(400);
    expect(invalidParams.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "params.conversationId" }),
      ]),
    );
  });

  it("sets, reads, and clears typing status", async () => {
    await db.insert(users).values({
      id: "api-test-user",
      email: "typing@example.com",
      name: "Test User",
    });
    const [conversation] = await db.insert(conversations).values({
      createdBy: "api-test-user",
      isGroup: false,
    }).returning();
    await db.insert(conversationMembers).values({
      conversationId: conversation.id,
      userId: "api-test-user",
    });

    const initialResponse = await request(app).get(
      `/api/conversations/${conversation.id}/typing`,
    );
    const setResponse = await request(app)
      .post(`/api/conversations/${conversation.id}/typing`)
      .send({ isTyping: true });
    const activeResponse = await request(app).get(
      `/api/conversations/${conversation.id}/typing`,
    );
    const clearResponse = await request(app)
      .post(`/api/conversations/${conversation.id}/typing`)
      .send({ isTyping: false });
    const clearedResponse = await request(app).get(
      `/api/conversations/${conversation.id}/typing`,
    );

    expect(initialResponse.status).toBe(200);
    expect(initialResponse.body).toEqual([]);
    expect(setResponse.status).toBe(200);
    expect(setResponse.body).toEqual({ ok: true });
    expect(activeResponse.body).toEqual([
      { userId: "api-test-user", userName: "Test User" },
    ]);
    expect(clearResponse.status).toBe(200);
    expect(clearedResponse.body).toEqual([]);
  });
});
