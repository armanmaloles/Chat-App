import type { Express } from "express";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loadApp, queryMocks } from "./fixtures";

describe("users API", () => {
  let app: Express;

  beforeAll(async () => {
    app = await loadApp();
  });

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("creates a user", async () => {
    const user = { id: "api-test-user", name: "Test User" };
    queryMocks.createUser.mockResolvedValue(user);

    const response = await request(app).post("/api/users").send(user);

    expect(response.status).toBe(201);
    expect(response.body).toEqual(user);
    expect(queryMocks.createUser).toHaveBeenCalledWith(user);
  });

  it("upserts a user", async () => {
    const user = {
      id: "api-test-user",
      email: "test@example.com",
      name: "Test User",
    };
    queryMocks.upsertUser.mockResolvedValue(user);

    const response = await request(app).post("/api/users/upsert").send(user);

    expect(response.status).toBe(200);
    expect(response.body).toEqual(user);
    expect(queryMocks.upsertUser).toHaveBeenCalledWith(user);
  });

  it("rejects an upsert request without user data", async () => {
    const response = await request(app).post("/api/users/upsert");

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: "User ID, email, and name are required",
    });
    expect(queryMocks.upsertUser).not.toHaveBeenCalled();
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
    queryMocks.getAllUsers.mockResolvedValue([]);

    const response = await request(app).get("/api/users");

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  it("gets a user by ID", async () => {
    const user = { id: "user-2", name: "Another User" };
    queryMocks.getUserById.mockResolvedValue(user);

    const response = await request(app).get("/api/users/user-2");

    expect(response.status).toBe(200);
    expect(response.body).toEqual(user);
    expect(queryMocks.getUserById).toHaveBeenCalledWith("user-2");
  });

  it("updates a user", async () => {
    const update = { name: "Updated User" };
    const user = { id: "user-2", ...update };
    queryMocks.updateUser.mockResolvedValue(user);

    const response = await request(app).put("/api/users/user-2").send(update);

    expect(response.status).toBe(200);
    expect(response.body).toEqual(user);
    expect(queryMocks.updateUser).toHaveBeenCalledWith("user-2", update);
  });

  it("deletes the authenticated user's account", async () => {
    queryMocks.deleteUser.mockResolvedValue({ id: "api-test-user" });

    const response = await request(app).delete("/api/users/api-test-user");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ message: "User account deleted" });
    expect(queryMocks.deleteUser).toHaveBeenCalledWith("api-test-user");
  });
});
