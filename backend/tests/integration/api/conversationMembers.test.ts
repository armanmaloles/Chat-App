import type { Express } from "express";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { loadApp } from "./fixtures";
import { db } from "../../../src/db";
import { conversationMembers, conversations, users } from "../../../src/db/schema";

describe("conversation members API", () => {
  let app: Express;
  const conversationId = "123e4567-e89b-42d3-a456-426614174000";

  beforeAll(async () => {
    app = await loadApp();
  });

  it("rejects invalid member payloads and conversation identifiers", async () => {
    const invalidBody = await request(app)
      .post(`/api/conversations/${conversationId}/members`)
      .send({ userId: 7 });
    const invalidParams = await request(app).get(
      "/api/conversations/not-a-uuid/members",
    );

    expect(invalidBody.status).toBe(400);
    expect(invalidBody.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "body.userId" })]),
    );
    expect(invalidParams.status).toBe(400);
    expect(invalidParams.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "params.conversationId" }),
      ]),
    );
  });

  it("lists members", async () => {
    await db.insert(users).values([
      { id: "api-test-user", email: "owner@example.com", name: "Owner" },
      { id: "user-2", email: "member@example.com", name: "Member" },
    ]);
    const [conversation] = await db.insert(conversations).values({
      createdBy: "api-test-user",
      isGroup: true,
    }).returning();
    await db.insert(conversationMembers).values([
      { conversationId: conversation.id, userId: "api-test-user" },
      { conversationId: conversation.id, userId: "user-2" },
    ]);

    const response = await request(app).get(
      `/api/conversations/${conversation.id}/members`,
    );

    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(2);
  });

  it("adds a member", async () => {
    await db.insert(users).values([
      { id: "api-test-user", email: "owner@example.com", name: "Owner" },
      { id: "user-2", email: "member@example.com", name: "Member" },
    ]);
    const [conversation] = await db.insert(conversations).values({
      createdBy: "api-test-user",
      isGroup: false,
    }).returning();

    const response = await request(app)
      .post(`/api/conversations/${conversation.id}/members`)
      .send({ userId: "user-2" });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      conversationId: conversation.id,
      userId: "user-2",
    });
  });

  it("updates member settings", async () => {
    await db.insert(users).values([
      { id: "api-test-user", email: "owner@example.com", name: "Owner" },
      { id: "user-2", email: "member@example.com", name: "Member" },
    ]);
    const [conversation] = await db.insert(conversations).values({
      createdBy: "api-test-user",
      isGroup: true,
    }).returning();
    await db.insert(conversationMembers).values({
      conversationId: conversation.id,
      userId: "user-2",
    });

    const response = await request(app)
      .put(`/api/conversations/${conversation.id}/members/user-2/settings`)
      .send({ notificationsEnabled: false });

    expect(response.status).toBe(200);
    expect(response.body.notificationsEnabled).toBe(false);
  });

  it("removes a member", async () => {
    await db.insert(users).values([
      { id: "api-test-user", email: "owner@example.com", name: "Owner" },
      { id: "user-2", email: "member@example.com", name: "Member" },
    ]);
    const [conversation] = await db.insert(conversations).values({
      createdBy: "api-test-user",
      isGroup: false,
    }).returning();
    await db.insert(conversationMembers).values({
      conversationId: conversation.id,
      userId: "user-2",
    });

    const response = await request(app).delete(
      `/api/conversations/${conversation.id}/members/user-2`,
    );

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      conversationId: conversation.id,
      userId: "user-2",
    });
  });
});
