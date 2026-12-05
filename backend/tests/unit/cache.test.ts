import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  client: null as {
    status: string;
    get: ReturnType<typeof vi.fn>;
    set: ReturnType<typeof vi.fn>;
    del: ReturnType<typeof vi.fn>;
  } | null,
}));

vi.mock("../../src/config/redis", () => ({
  get redisClient() {
    return state.client;
  },
}));

import {
  getCachedOrLoad,
  invalidateCacheKeys,
  invalidateConversationCaches,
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
});
