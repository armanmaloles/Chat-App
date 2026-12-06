import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  client: null as {
    status: string;
    get: ReturnType<typeof vi.fn>;
    set: ReturnType<typeof vi.fn>;
    del: ReturnType<typeof vi.fn>;
  } | null,
}));

const queryState = vi.hoisted(() => ({
  getConversationMembers: vi.fn(),
  getUserConversations: vi.fn(),
}));

vi.mock("../../src/config/redis", () => ({
  get redisClient() {
    return state.client;
  },
}));
vi.mock("../../src/db/queries", () => ({
  getConversationMembers: queryState.getConversationMembers,
  getUserConversations: queryState.getUserConversations,
}));

import {
  getCachedOrLoad,
  invalidateCacheKeys,
  invalidateConversationCaches,
  invalidateUserConversationCaches,
} from "../../src/services/cache";

const createRedisStub = () => ({
  status: "ready",
  get: vi.fn(),
  set: vi.fn().mockResolvedValue("OK"),
  del: vi.fn().mockResolvedValue(1),
});

beforeEach(() => {
  state.client = createRedisStub();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Redis cache helpers", () => {
  it("returns cached values without loading PostgreSQL", async () => {
    state.client?.get.mockResolvedValue(JSON.stringify({ value: "cached" }));
    const load = vi.fn().mockResolvedValue({ value: "database" });

    await expect(getCachedOrLoad("test:hit", 60, load)).resolves.toEqual({
      value: "cached",
    });
    expect(load).not.toHaveBeenCalled();
  });

  it("loads cache misses and stores them with the requested expiry", async () => {
    state.client?.get.mockResolvedValue(null);
    const load = vi.fn().mockResolvedValue({ value: "database" });

    await expect(getCachedOrLoad("test:miss", 90, load)).resolves.toEqual({
      value: "database",
    });
    expect(state.client?.set).toHaveBeenCalledWith(
      "test:miss",
      JSON.stringify({ value: "database" }),
      "EX",
      90,
    );
  });

  it("deletes malformed cached values and reloads them", async () => {
    state.client?.get.mockResolvedValue("{invalid json");
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const load = vi.fn().mockResolvedValue({ value: "fresh" });

    await expect(getCachedOrLoad("test:malformed", 30, load)).resolves.toEqual({
      value: "fresh",
    });

    expect(state.client?.del).toHaveBeenCalledWith("test:malformed");
    expect(state.client?.set).toHaveBeenCalledWith(
      "test:malformed",
      JSON.stringify({ value: "fresh" }),
      "EX",
      30,
    );
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining("[Redis] Cache deserialize failed:"),
    );
  });

  it("returns undefined without caching and tolerates Redis write failures", async () => {
    state.client?.get.mockResolvedValue(null);
    const load = vi.fn().mockResolvedValue(undefined);
    await expect(getCachedOrLoad("test:undefined", 30, load)).resolves.toBe(
      undefined,
    );
    expect(state.client?.set).not.toHaveBeenCalled();

    state.client?.set.mockRejectedValue("write failed");
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    await expect(
      getCachedOrLoad("test:write-failure", 30, async () => "loaded"),
    ).resolves.toBe("loaded");
    expect(consoleError).toHaveBeenCalledWith(
      "[Redis] Cache write failed: unknown error",
    );
  });

  it("uses the database when Redis reads fail and invalidates affected keys", async () => {
    state.client?.get.mockRejectedValue(new Error("redis unavailable"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const load = vi.fn().mockResolvedValue({ value: "database" });

    await expect(getCachedOrLoad("test:fallback", 30, load)).resolves.toEqual({
      value: "database",
    });
    await invalidateCacheKeys("test:fallback", "test:related");

    expect(load).toHaveBeenCalledOnce();
    expect(state.client?.del).toHaveBeenCalledWith(
      "test:fallback",
      "test:related",
    );
  });

  it("invalidates message, detail, and member-list cache entries together", async () => {
    await invalidateConversationCaches("conversation-1", ["user-1", "user-2"]);

    expect(state.client?.del).toHaveBeenCalledWith(
      "conversation:conversation-1",
      "messages:conversation-1:recent:20",
      "conversations:user-1",
      "conversations:user-2",
    );
  });

  it("skips invalidation while Redis is not ready", async () => {
    if (state.client) state.client.status = "connecting";

    await invalidateCacheKeys("test:unavailable");

    expect(state.client?.del).not.toHaveBeenCalled();
  });

  it("logs cache invalidation failures", async () => {
    state.client?.del.mockRejectedValue("offline");
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    await invalidateCacheKeys("test:failure");

    expect(consoleError).toHaveBeenCalledWith(
      "[Redis] Cache invalidation failed: unknown error",
    );
  });

  it("invalidates cache entries for every conversation membership", async () => {
    queryState.getUserConversations.mockResolvedValue([
      { conversation: { id: "conversation-1" } },
      { conversation: null },
    ]);
    queryState.getConversationMembers.mockResolvedValue([
      { userId: "user-1" },
      { userId: "user-2" },
    ]);

    await invalidateUserConversationCaches("user-1");

    expect(queryState.getConversationMembers).toHaveBeenCalledWith(
      "conversation-1",
    );
    expect(state.client?.del).toHaveBeenCalledWith(
      "conversation:conversation-1",
      "messages:conversation-1:recent:20",
      "conversations:user-1",
      "conversations:user-2",
    );
  });

  it("logs failures while loading a user's conversations for invalidation", async () => {
    queryState.getUserConversations.mockRejectedValue(new Error("database down"));
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    await invalidateUserConversationCaches("user-1");

    expect(consoleError).toHaveBeenCalledWith(
      "[Cache] User conversation invalidation failed: database down",
    );
  });
});
