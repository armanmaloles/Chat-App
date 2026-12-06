import type { Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearActiveHandler,
  createUserHandler,
  deleteUserHandler,
  isUserActive,
  getUserHandler,
  getUsersHandler,
  setActiveHandler,
  updateUserHandler,
  upsertUserHandler,
} from "../../src/controllers/usersController";
import {
  createUser,
  deleteUser,
  getAllUsers,
  getUserById,
  getUserConversations,
  updateUser,
  upsertUser,
} from "../../src/db/queries";
import * as presence from "../../src/services/presence";

vi.mock("../../src/db/queries", () => ({
  createUser: vi.fn(),
  getAllUsers: vi.fn(),
  getUserById: vi.fn(),
  getUserConversations: vi.fn(),
  updateUser: vi.fn(),
  upsertUser: vi.fn(),
  deleteUser: vi.fn(),
}));
vi.mock("../../src/config/redis", () => ({ redisClient: null }));

const createRequest = (overrides: Record<string, unknown> = {}) =>
  ({ params: {}, body: {}, ...overrides }) as unknown as Request;

const createResponse = () =>
  ({
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  }) as unknown as Response;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getUserConversations).mockResolvedValue([] as never);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("user handlers", () => {
  it("returns a user when the requested ID exists", async () => {
    const user = { id: "user-1", name: "Arman" };
    vi.mocked(getUserById).mockResolvedValue(user as never);
    const response = createResponse();

    await getUserHandler(
      createRequest({ params: { id: ["user-1"] } }),
      response,
    );

    expect(getUserById).toHaveBeenCalledWith("user-1");
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith(user);
  });

  it("returns 404 when the requested user does not exist", async () => {
    vi.mocked(getUserById).mockResolvedValue(undefined as never);
    const response = createResponse();

    await getUserHandler(createRequest({ params: { id: "missing" } }), response);

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.json).toHaveBeenCalledWith({ error: "User not found" });
  });

  it("creates a user", async () => {
    const body = { id: "user-1", email: "person@example.com" };
    const user = { ...body, name: "Arman" };
    vi.mocked(createUser).mockResolvedValue(user as never);
    const response = createResponse();

    await createUserHandler(createRequest({ body }), response);

    expect(createUser).toHaveBeenCalledWith(body);
    expect(response.status).toHaveBeenCalledWith(201);
    expect(response.json).toHaveBeenCalledWith(user);
  });

  it("prevents creating a user for another authenticated account", async () => {
    const response = createResponse();

    await createUserHandler(
      createRequest({
        auth: { userId: "user-1" },
        body: { id: "user-2", email: "other@example.com" },
      }),
      response,
    );

    expect(createUser).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(403);
  });

  it("returns 500 when user creation fails", async () => {
    vi.mocked(createUser).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await createUserHandler(createRequest(), response);

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({ error: "Failed to create user" });
  });

  it("saves a user with the upsert handler", async () => {
    const user = { id: "user-1", email: "person@example.com", name: "Arman" };
    vi.mocked(upsertUser).mockResolvedValue(user as never);
    const response = createResponse();

    await upsertUserHandler(createRequest({ body: user }), response);

    expect(upsertUser).toHaveBeenCalledWith(user);
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith(user);
  });

  it("rejects an upsert request without required user data", async () => {
    const response = createResponse();

    await upsertUserHandler(createRequest({ body: undefined }), response);

    expect(upsertUser).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({
      error: "User ID, email, and name are required",
    });
  });

  it("returns 500 when upserting a user fails", async () => {
    vi.mocked(upsertUser).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await upsertUserHandler(
      createRequest({
        body: { id: "user-1", email: "person@example.com", name: "Arman" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({ error: "Failed to save user" });
  });

  it("returns 500 when the user list cannot be loaded", async () => {
    vi.mocked(getAllUsers).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await getUsersHandler(createRequest(), response);

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({ error: "Failed to fetch users" });
  });

  it("requires authentication to update active status", async () => {
    const activeResponse = createResponse();
    const clearResponse = createResponse();

    await setActiveHandler(createRequest(), activeResponse);
    await clearActiveHandler(createRequest(), clearResponse);

    expect(activeResponse.status).toHaveBeenCalledWith(401);
    expect(clearResponse.status).toHaveBeenCalledWith(401);
  });

  it("expires active users after the inactivity timeout", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const userId = "vitest-expiring-user";
    await setActiveHandler(
      createRequest({ auth: { userId } }),
      createResponse(),
    );
    await expect(isUserActive(userId)).resolves.toBe(true);

    vi.setSystemTime(new Date("2026-01-01T00:00:45.001Z"));
    vi.mocked(getAllUsers).mockResolvedValue([{ id: userId }] as never);
    const response = createResponse();
    await getUsersHandler(createRequest(), response);

    expect(response.json).toHaveBeenCalledWith([{ id: userId, isActive: false }]);
    await expect(isUserActive(userId)).resolves.toBe(false);
    vi.useRealTimers();
  });

  it("returns 500 when looking up a user fails", async () => {
    vi.mocked(getUserById).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await getUserHandler(
      createRequest({ params: { id: "user-1" } }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({ error: "Failed to fetch user" });
  });

  it("updates a user", async () => {
    const body = { name: "Updated" };
    const user = { id: "user-1", ...body };
    vi.mocked(updateUser).mockResolvedValue(user as never);
    const response = createResponse();

    await updateUserHandler(
      createRequest({ params: { id: ["user-1"] }, body }),
      response,
    );

    expect(updateUser).toHaveBeenCalledWith("user-1", body);
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith(user);
  });

  it("returns 404 when an update targets a missing user", async () => {
    vi.mocked(updateUser).mockResolvedValue(undefined as never);
    const response = createResponse();

    await updateUserHandler(
      createRequest({ params: { id: "missing" }, body: { name: "Updated" } }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.json).toHaveBeenCalledWith({ error: "User not found" });
  });

  it("returns 404 when updating a missing user", async () => {
    vi.mocked(updateUser).mockResolvedValue(undefined as never);
    const response = createResponse();

    await updateUserHandler(
      createRequest({ params: { id: "missing" }, body: { name: "Updated" } }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.json).toHaveBeenCalledWith({ error: "User not found" });
  });

  it("returns 500 when updating a user fails", async () => {
    vi.mocked(updateUser).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await updateUserHandler(
      createRequest({ params: { id: "user-1" }, body: {} }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({ error: "Failed to update user" });
  });

  it("requires authentication before deleting an account", async () => {
    const response = createResponse();

    await deleteUserHandler(createRequest({ params: { id: "user-1" } }), response);

    expect(response.status).toHaveBeenCalledWith(401);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("prevents a user from deleting another account", async () => {
    const response = createResponse();

    await deleteUserHandler(
      createRequest({
        params: { id: "user-2" },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(403);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it("deletes the authenticated user's account", async () => {
    vi.mocked(deleteUser).mockResolvedValue({ id: "user-1" } as never);
    const response = createResponse();

    await deleteUserHandler(
      createRequest({
        params: { id: ["user-1"] },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(deleteUser).toHaveBeenCalledWith("user-1");
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({
      message: "User account deleted",
    });
  });

  it("returns 404 when deleting a user that no longer exists", async () => {
    vi.mocked(deleteUser).mockResolvedValue(undefined as never);
    const response = createResponse();

    await deleteUserHandler(
      createRequest({
        params: { id: "user-1" },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.json).toHaveBeenCalledWith({ error: "User not found" });
  });

  it("returns 500 when deleting a user fails", async () => {
    vi.mocked(deleteUser).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await deleteUserHandler(
      createRequest({
        params: { id: "user-1" },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({ error: "Failed to delete user" });
  });

  it("returns 500 when setting active status fails", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("clock unavailable");
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await setActiveHandler(
      createRequest({ auth: { userId: "user-clock-error" } }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      error: "Failed to update active status",
    });
  });

  it("clears active status without requiring a clock read", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("clock unavailable");
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await clearActiveHandler(
      createRequest({ auth: { userId: "user-clock-error" } }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({ ok: true });
  });

  it("returns an error when clearing active status fails", async () => {
    vi.spyOn(presence, "clearHeartbeat").mockRejectedValue(
      new Error("presence unavailable"),
    );
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await clearActiveHandler(
      createRequest({ auth: { userId: "user-1" } }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      error: "Failed to clear active status",
    });
  });

  it("marks an active user in the user list and clears the active state", async () => {
    const user = { id: "vitest-active-user", name: "Arman" };
    vi.mocked(getAllUsers).mockResolvedValue([user] as never);
    const activeResponse = createResponse();
    const listResponse = createResponse();

    await setActiveHandler(
      createRequest({ auth: { userId: user.id } }),
      activeResponse,
    );
    await getUsersHandler(createRequest(), listResponse);

    expect(activeResponse.status).toHaveBeenCalledWith(200);
    expect(listResponse.json).toHaveBeenCalledWith([{ ...user, isActive: true }]);

    const clearResponse = createResponse();
    await clearActiveHandler(
      createRequest({ auth: { userId: user.id } }),
      clearResponse,
    );
    const updatedListResponse = createResponse();
    await getUsersHandler(createRequest(), updatedListResponse);

    expect(clearResponse.status).toHaveBeenCalledWith(200);
    expect(updatedListResponse.json).toHaveBeenCalledWith([
      { ...user, isActive: false },
    ]);
  });
});
