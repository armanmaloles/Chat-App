import type { Express } from "express";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { loadApp } from "./fixtures";
import { db } from "../../../src/db";
import { conversations, users, conversationMembers } from "../../../src/db/schema";
import { eq } from "drizzle-orm";

describe("conversations API", () => {
  let app: Express;

  beforeAll(async () => {
    app = await loadApp();
  });

  it("creates a conversation", async () => {
    await db.insert(users).values({
      id: "api-test-user",
      email: "owner@example.com",
      name: "Owner",
    });
    const body = { name: "Integration Test", isGroup: true, createdBy: "api-test-user" };

    const response = await request(app).post("/api/conversations").send(body);

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject(body);
  });

  it("gets a conversation by ID", async () => {
    await db.insert(users).values({
      id: "api-test-user",
      email: "owner@example.com",
      name: "Owner",
    });
    const [conversation] = await db.insert(conversations).values({
      createdBy: "api-test-user",
      name: "Lookup Test",
      isGroup: true,
    }).returning();

    const response = await request(app).get(`/api/conversations/${conversation.id}`);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: conversation.id, name: conversation.name });
  });

  it("lists a user's conversations", async () => {
    await db.insert(users).values({
      id: "api-test-user",
      email: "member@example.com",
      name: "Member",
    });
    const [conversation] = await db.insert(conversations).values({
      createdBy: "api-test-user",
      name: "Member Conversation",
      isGroup: false,
    }).returning();
    await db.insert(conversationMembers).values({
      conversationId: conversation.id,
      userId: "api-test-user",
    });

    const response = await request(app).get("/api/users/api-test-user/conversations");

    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(1);
  });
});
