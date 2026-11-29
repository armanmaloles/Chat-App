import type { Express } from "express";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { loadApp } from "./fixtures";
import { db } from "../../../src/db";
import { users } from "../../../src/db/schema";
import { eq } from "drizzle-orm";

describe("users API", () => {
  let app: Express;

  beforeAll(async () => {
    app = await loadApp();
  });

  it("creates a user", async () => {
    const user = {
      id: "api-test-user",
      email: "test@example.com",
      name: "Test User",
    };

    const response = await request(app).post("/api/users").send(user);

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject(user);
    const persisted = await db.query.users.findFirst({
      where: eq(users.id, user.id),
    });
    expect(persisted).toMatchObject(user);
  });

  it("upserts a user", async () => {
    const user = {
      id: "api-test-user",
      email: "test@example.com",
      name: "Test User",
    };
    const response = await request(app).post("/api/users/upsert").send(user);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject(user);
    const persisted = await db.query.users.findFirst({
      where: eq(users.id, user.id),
    });
    expect(persisted).toMatchObject(user);
  });

  it("rejects an upsert request without user data", async () => {
    const response = await request(app).post("/api/users/upsert");

    expect(response.status).toBe(400);
    expect(response.body.error).toBe("Validation failed");
    expect(response.body.details).toEqual([
      expect.objectContaining({ path: "body", code: "invalid_type" }),
    ]);
  });

  it("rejects attempts to set protected user fields", async () => {
    const response = await request(app).post("/api/users").send({
      id: "api-test-user",
      email: "test@example.com",
      name: "Test User",
      isDeleted: true,
    });

    expect(response.status).toBe(400);
    expect(response.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "body.isDeleted" }),
      ]),
    );

    const mismatchedIdentity = await request(app).post("/api/users/upsert").send({
      id: "another-user",
      email: "test@example.com",
      name: "Test User",
    });
    expect(mismatchedIdentity.status).toBe(403);
  });

  it("sets and clears the active user status", async () => {
    const setResponse = await request(app).post("/api/users/active");
    const clearResponse = await request(app).delete("/api/users/active");

    expect(setResponse.status).toBe(200);
    expect(setResponse.body).toEqual({ ok: true });
    expect(clearResponse.status).toBe(200);
    expect(clearResponse.body).toEqual({ ok: true });
  });

  it("lists users", async () => {
    const response = await request(app).get("/api/users");

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  it("gets a user by ID", async () => {
    const user = { id: "user-2", name: "Another User" };
    await db.insert(users).values({
      id: "user-2",
      email: "another@example.com",
      name: "Another User",
    });

    const response = await request(app).get("/api/users/user-2");

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject(user);
  });

  it("updates a user", async () => {
    const update = { name: "Updated User" };
    const user = { id: "user-2", ...update };
    await db.insert(users).values({
      id: "user-2",
      email: "another@example.com",
      name: "Before Update",
    });

    const response = await request(app).put("/api/users/user-2").send(update);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject(user);
    const persisted = await db.query.users.findFirst({
      where: eq(users.id, "user-2"),
    });
    expect(persisted?.name).toBe("Updated User");
  });

  it("deletes the authenticated user's account", async () => {
    await db.insert(users).values({
      id: "api-test-user",
      email: "delete@example.com",
      name: "Delete Me",
    });

    const response = await request(app).delete("/api/users/api-test-user");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ message: "User account deleted" });
    const persisted = await db.query.users.findFirst({
      where: eq(users.id, "api-test-user"),
    });
    expect(persisted?.isDeleted).toBe(true);
  });
});
