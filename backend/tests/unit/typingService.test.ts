import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  client: null as {
    status: string;
    pipeline: ReturnType<typeof vi.fn>;
    multi: ReturnType<typeof vi.fn>;
    smembers: ReturnType<typeof vi.fn>;
    mget: ReturnType<typeof vi.fn>;
    srem: ReturnType<typeof vi.fn>;
  } | null,
}));

vi.mock("../../src/config/redis", () => ({
  get redisClient() {
    return state.client;
  },
  assertRedisPipelineSucceeded: (
    results: Array<[Error | null, unknown]> | null,
  ) => {
    const error = results?.find(([commandError]) => commandError)?.[0];
    if (error) throw error;
  },
}));

import {
  getTypingUsers,
  setTypingUser,
  type TypingUser,
} from "../../src/services/typing";

const createRedisClient = () => {
  const pipeline = {
    set: vi.fn().mockReturnThis(),
    sadd: vi.fn().mockReturnThis(),
    expire: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([]),
  };
  const transaction = {
    del: vi.fn().mockReturnThis(),
    srem: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([]),
  };

  return {
    status: "ready",
    pipeline: vi.fn(() => pipeline),
    multi: vi.fn(() => transaction),
    smembers: vi.fn().mockResolvedValue([]),
    mget: vi.fn().mockResolvedValue([]),
    srem: vi.fn().mockResolvedValue(0),
    pipelineCommands: pipeline,
    transaction,
  };
};

beforeEach(() => {
  vi.useRealTimers();
  state.client = null;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("typing status storage", () => {
  it("writes typing state to Redis and removes it when typing stops", async () => {
    const client = createRedisClient();
    state.client = client;
    const user: TypingUser = { userId: "user-1", userName: "Ada" };

    await setTypingUser("conversation-1", user, true);

    expect(client.pipelineCommands.set).toHaveBeenCalledWith(
      "typing:conversation-1:user-1",
      JSON.stringify(user),
      "EX",
      5,
    );
    expect(client.pipelineCommands.sadd).toHaveBeenCalledWith(
      "typing:conversation-1:users",
      "user-1",
    );
    expect(client.pipelineCommands.expire).toHaveBeenCalledWith(
      "typing:conversation-1:users",
      10,
    );

    await setTypingUser("conversation-1", user, false);

    expect(client.transaction.del).toHaveBeenCalledWith(
      "typing:conversation-1:user-1",
    );
    expect(client.transaction.srem).toHaveBeenCalledWith(
      "typing:conversation-1:users",
      "user-1",
    );
    await expect(getTypingUsers("conversation-1")).resolves.toEqual([]);
  });

  it("returns active Redis users and removes expired or malformed entries", async () => {
    const client = createRedisClient();
    state.client = client;
    client.smembers.mockResolvedValue(["active", "expired", "malformed"]);
    client.mget.mockResolvedValue([
      JSON.stringify({ userId: "active", userName: "Ada" }),
      null,
      "{malformed",
    ]);
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    await expect(getTypingUsers("conversation-redis")).resolves.toEqual([
      { userId: "active", userName: "Ada" },
    ]);

    expect(client.mget).toHaveBeenCalledWith(
      "typing:conversation-redis:active",
      "typing:conversation-redis:expired",
      "typing:conversation-redis:malformed",
    );
    expect(client.srem).toHaveBeenCalledWith(
      "typing:conversation-redis:users",
      "expired",
      "malformed",
    );
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining("[Redis] Typing deserialize failed:"),
    );
  });

  it("returns an empty list without fetching values when Redis has no users", async () => {
    const client = createRedisClient();
    state.client = client;

    await expect(getTypingUsers("conversation-empty")).resolves.toEqual([]);

    expect(client.mget).not.toHaveBeenCalled();
  });

  it("falls back to local typing state when Redis lookups fail", async () => {
    vi.useFakeTimers();
    const client = createRedisClient();
    client.status = "end";
    state.client = client;
    const user = { userId: "local-user", userName: "Grace" };
    await setTypingUser("conversation-local", user, true);
    client.status = "ready";
    client.smembers.mockRejectedValue(new Error("Redis unavailable"));
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    await expect(getTypingUsers("conversation-local")).resolves.toEqual([user]);
    expect(consoleError).toHaveBeenCalledWith(
      "[Redis] Typing lookup failed: Redis unavailable",
    );
  });

  it("replaces local typing timers and removes entries that expire before the timer fires", async () => {
    vi.useFakeTimers();
    const client = createRedisClient();
    client.status = "end";
    state.client = client;
    const user = { userId: "refresh-user", userName: "Ada" };

    await setTypingUser("conversation-refresh", user, true);
    vi.advanceTimersByTime(4_000);
    await setTypingUser("conversation-refresh", user, true);
    vi.setSystemTime(Date.now() + 5_001);

    await expect(getTypingUsers("conversation-refresh")).resolves.toEqual([]);
  });

  it("uses local state when Redis pipeline results report a command failure", async () => {
    const client = createRedisClient();
    client.pipelineCommands.exec.mockResolvedValue([
      [new Error("command failed"), null],
    ]);
    state.client = client;
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    await setTypingUser(
      "conversation-command-error",
      { userId: "user-command-error", userName: "Fallback" },
      true,
    );

    expect(consoleError).toHaveBeenCalledWith(
      "[Redis] Typing update failed: command failed",
    );
    expect(client.pipelineCommands.exec).toHaveBeenCalledOnce();
  });
});
