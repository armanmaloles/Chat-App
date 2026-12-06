import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  client: null as {
    status: string;
    pipeline: ReturnType<typeof vi.fn>;
    exists: ReturnType<typeof vi.fn>;
    scard: ReturnType<typeof vi.fn>;
    del: ReturnType<typeof vi.fn>;
    srem: ReturnType<typeof vi.fn>;
    get: ReturnType<typeof vi.fn>;
    multi: ReturnType<typeof vi.fn>;
  } | null,
}));

vi.mock("../../src/config/redis", () => ({
  get redisClient() {
    return state.client;
  },
}));

import {
  addUserSocket,
  clearHeartbeat,
  getLastSeen,
  isUserActive,
  recordHeartbeat,
  removeUserSocket,
} from "../../src/services/presence";

const createRedisClient = () => {
  const pipeline = {
    set: vi.fn().mockReturnThis(),
    sadd: vi.fn().mockReturnThis(),
    expire: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([]),
  };
  const transaction = {
    del: vi.fn().mockReturnThis(),
    set: vi.fn().mockReturnThis(),
    exec: vi.fn().mockResolvedValue([]),
  };

  return {
    status: "ready",
    pipeline: vi.fn(() => pipeline),
    exists: vi.fn().mockResolvedValue(0),
    scard: vi.fn().mockResolvedValue(0),
    del: vi.fn().mockResolvedValue(1),
    srem: vi.fn().mockResolvedValue(1),
    get: vi.fn().mockResolvedValue(null),
    multi: vi.fn(() => transaction),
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

describe("local presence fallback", () => {
  it("keeps a user online while another of their sockets remains connected", async () => {
    await addUserSocket("presence-multi-tab", "socket-a");
    await addUserSocket("presence-multi-tab", "socket-b");

    await removeUserSocket("presence-multi-tab", "socket-a");
    await expect(isUserActive("presence-multi-tab")).resolves.toBe(true);

    await removeUserSocket("presence-multi-tab", "socket-b");
    await expect(isUserActive("presence-multi-tab")).resolves.toBe(false);
  });

  it("expires a heartbeat and clears it immediately when activity is disabled", async () => {
    state.client = null;
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    await recordHeartbeat("presence-heartbeat");
    await expect(isUserActive("presence-heartbeat")).resolves.toBe(true);

    vi.advanceTimersByTime(45_001);
    await expect(isUserActive("presence-heartbeat")).resolves.toBe(false);

    await recordHeartbeat("presence-clear");
    await clearHeartbeat("presence-clear");
    await expect(isUserActive("presence-clear")).resolves.toBe(false);
  });

  it("refreshes the local heartbeat timeout when activity is recorded again", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));

    await recordHeartbeat("presence-refresh-heartbeat");
    vi.advanceTimersByTime(30_000);
    await recordHeartbeat("presence-refresh-heartbeat");
    vi.advanceTimersByTime(30_001);
    await expect(isUserActive("presence-refresh-heartbeat")).resolves.toBe(true);

    vi.advanceTimersByTime(15_000);
    await expect(isUserActive("presence-refresh-heartbeat")).resolves.toBe(false);
  });

  it("falls back to local heartbeat state when Redis operations fail", async () => {
    state.client = {
      status: "ready",
      pipeline: vi.fn(() => {
        throw new Error("Redis unavailable");
      }),
      exists: vi.fn().mockRejectedValue(new Error("Redis unavailable")),
      scard: vi.fn().mockRejectedValue(new Error("Redis unavailable")),
    };
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await recordHeartbeat("presence-redis-failure");
    await expect(isUserActive("presence-redis-failure")).resolves.toBe(true);
    state.client = null;
  });

  it("writes heartbeats and reads online state through Redis", async () => {
    const client = createRedisClient();
    state.client = client;
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-02T03:04:05.000Z"));

    await recordHeartbeat("presence-redis-user");
    client.exists.mockResolvedValue(1);
    await expect(isUserActive("presence-redis-user")).resolves.toBe(true);

    expect(client.pipelineCommands.set).toHaveBeenNthCalledWith(
      1,
      "user:heartbeat:presence-redis-user",
      String(Date.now()),
      "EX",
      45,
    );
    expect(client.pipelineCommands.set).toHaveBeenNthCalledWith(
      3,
      "user:lastSeen:presence-redis-user",
      "2026-01-02T03:04:05.000Z",
      "EX",
      2_592_000,
    );
    expect(client.exists).toHaveBeenCalledWith("user:online:presence-redis-user");
    expect(client.scard).toHaveBeenCalledWith("user:sockets:presence-redis-user");
  });

  it("adds and removes Redis sockets and preserves presence for remaining sockets", async () => {
    const client = createRedisClient();
    state.client = client;

    await addUserSocket("presence-redis-socket", "socket-1");
    expect(client.pipelineCommands.sadd).toHaveBeenCalledWith(
      "user:sockets:presence-redis-socket",
      "socket-1",
    );
    expect(client.pipelineCommands.expire).toHaveBeenCalledWith(
      "user:sockets:presence-redis-socket",
      60,
    );

    client.scard.mockResolvedValue(1);
    client.exists.mockResolvedValue(1);
    await removeUserSocket("presence-redis-socket", "socket-1");

    expect(client.srem).toHaveBeenCalledWith(
      "user:sockets:presence-redis-socket",
      "socket-1",
    );
    expect(client.del).not.toHaveBeenCalled();
    expect(client.transaction.exec).not.toHaveBeenCalled();
  });

  it("clears Redis presence and records last-seen after the last socket disconnects", async () => {
    const client = createRedisClient();
    state.client = client;
    client.get.mockResolvedValue("2026-01-03T04:05:06.000Z");
    await addUserSocket("presence-last-socket", "socket-last");
    await recordHeartbeat("presence-last-socket");
    await expect(getLastSeen("presence-last-socket")).resolves.toBe(
      "2026-01-03T04:05:06.000Z",
    );

    await removeUserSocket("presence-last-socket", "socket-last");

    expect(client.del).toHaveBeenCalledWith("user:sockets:presence-last-socket");
    expect(client.transaction.del).toHaveBeenCalledWith(
      "user:online:presence-last-socket",
    );
    expect(client.transaction.set).toHaveBeenCalledWith(
      "user:lastSeen:presence-last-socket",
      expect.any(String),
      "EX",
      2_592_000,
    );
  });

  it("clears the heartbeat but preserves online presence while sockets remain", async () => {
    const client = createRedisClient();
    state.client = client;
    client.scard.mockResolvedValue(1);

    await clearHeartbeat("presence-socket-remains");

    expect(client.del).toHaveBeenCalledWith(
      "user:heartbeat:presence-socket-remains",
    );
    expect(client.del).not.toHaveBeenCalledWith(
      "user:online:presence-socket-remains",
    );
  });

  it("clears online Redis state when no sockets remain", async () => {
    const client = createRedisClient();
    state.client = client;

    await clearHeartbeat("presence-no-sockets");

    expect(client.del).toHaveBeenCalledWith(
      "user:heartbeat:presence-no-sockets",
    );
    expect(client.del).toHaveBeenCalledWith("user:online:presence-no-sockets");
  });

  it("falls back to local state when clearing a Redis heartbeat fails", async () => {
    const client = createRedisClient();
    client.scard.mockRejectedValue(new Error("Redis unavailable"));
    state.client = client;
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    await clearHeartbeat("presence-clear-error");

    expect(consoleError).toHaveBeenCalledWith(
      "[Redis] Presence clear heartbeat failed: Redis unavailable",
    );
  });

  it("refreshes the TTL for an existing local socket", async () => {
    vi.useFakeTimers();
    await addUserSocket("presence-socket-refresh", "socket-refresh");
    vi.advanceTimersByTime(30_000);
    await addUserSocket("presence-socket-refresh", "socket-refresh");

    vi.advanceTimersByTime(30_001);
    await expect(isUserActive("presence-socket-refresh")).resolves.toBe(true);

    vi.advanceTimersByTime(30_000);
    await expect(isUserActive("presence-socket-refresh")).resolves.toBe(false);
  });

  it("keeps local sockets online until their fallback TTL expires", async () => {
    vi.useFakeTimers();
    await addUserSocket("presence-local-expiry", "socket-expiry");
    await expect(isUserActive("presence-local-expiry")).resolves.toBe(true);

    vi.advanceTimersByTime(60_001);

    await expect(isUserActive("presence-local-expiry")).resolves.toBe(false);
  });

  it("uses local last-seen data and falls back when Redis lookups fail", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-04T05:06:07.000Z"));
    await recordHeartbeat("presence-local-last-seen");
    state.client = {
      ...createRedisClient(),
      get: vi.fn().mockRejectedValue(new Error("Redis unavailable")),
      exists: vi.fn().mockRejectedValue(new Error("Redis unavailable")),
      scard: vi.fn().mockRejectedValue(new Error("Redis unavailable")),
    };
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await expect(getLastSeen("presence-local-last-seen")).resolves.toBe(
      "2026-01-04T05:06:07.000Z",
    );
    await expect(isUserActive("presence-local-last-seen")).resolves.toBe(true);
  });
});
