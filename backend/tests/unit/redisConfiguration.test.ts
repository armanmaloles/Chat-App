import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  url: undefined as string | undefined,
  clients: [] as Array<{
    url: string;
    options: Record<string, unknown>;
    status: string;
    connect: ReturnType<typeof vi.fn>;
    duplicate: ReturnType<typeof vi.fn>;
    on: ReturnType<typeof vi.fn>;
    quit: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }>,
}));

vi.mock("../../src/config/env", () => ({
  ENV: {
    get REDIS_URL() {
      return state.url;
    },
  },
}));

vi.mock("ioredis", () => {
  class RedisStub {
    url: string;
    options: Record<string, unknown>;
    status = "ready";
    connect = vi.fn().mockResolvedValue(undefined);
    duplicate = vi.fn(() => new RedisStub(this.url, this.options));
    on = vi.fn();
    quit = vi.fn().mockResolvedValue("OK");
    disconnect = vi.fn();

    constructor(url: string, options: Record<string, unknown>) {
      this.url = url;
      this.options = options;
      state.clients.push(this as (typeof state.clients)[number]);
    }
  }
  return { default: RedisStub };
});

beforeEach(() => {
  vi.resetModules();
  state.clients = [];
  state.url = undefined;
});

describe("Redis connection configuration", () => {
  it("does not create Redis connections when REDIS_URL is unset", async () => {
    const redis = await import("../../src/config/redis");

    expect(redis.redisClient).toBeNull();
    expect(redis.redisPublisher).toBeNull();
    expect(redis.redisSubscriber).toBeNull();
    expect(state.clients).toHaveLength(0);
    await expect(redis.connectRedis()).resolves.toBe(false);
  });

  it("creates independent publisher/subscriber clients with bounded retries", async () => {
    state.url = "redis://user:pass@localhost:6379";
    const redis = await import("../../src/config/redis");

    expect(redis.redisClient).not.toBeNull();
    expect(redis.redisPublisher).not.toBe(redis.redisClient);
    expect(redis.redisSubscriber).not.toBe(redis.redisClient);
    expect(state.clients).toHaveLength(3);

    const retryStrategy = state.clients[0].options.retryStrategy as (
      attempt: number,
    ) => number | null;
    expect(retryStrategy(5)).not.toBeNull();
    expect(retryStrategy(6)).toBeNull();
    await expect(redis.connectRedis()).resolves.toBe(true);

    await redis.closeRedis();
    expect(state.clients.every((client) => client.quit.mock.calls.length === 1)).toBe(
      true,
    );
  });

  it("logs Redis connection events without exposing credentials", async () => {
    state.url = "redis://user:pass@localhost:6379";
    const redis = await import("../../src/config/redis");
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const consoleWarn = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const client = state.clients[0];
    const errorHandler = client.on.mock.calls.find(
      ([event]) => event === "error",
    )?.[1] as (error: Error) => void;
    const reconnectHandler = client.on.mock.calls.find(
      ([event]) => event === "reconnecting",
    )?.[1] as () => void;

    errorHandler(new Error("failed redis://user:pass@localhost:6379"));
    reconnectHandler();

    expect(consoleError).toHaveBeenCalledWith(
      "[Redis] Connection error:",
      "failed redis://[redacted]@localhost:6379",
    );
    expect(consoleWarn).toHaveBeenCalledWith("[Redis] Reconnecting");
    expect(redis.redisClient).not.toBeNull();
  });

  it("throws when a Redis pipeline contains a command error", async () => {
    const redis = await import("../../src/config/redis");

    expect(() =>
      redis.assertRedisPipelineSucceeded([
        [new Error("command failed"), null],
      ]),
    ).toThrow("command failed");
    expect(() => redis.assertRedisPipelineSucceeded(null)).not.toThrow();
  });

  it("continues without Redis if connection attempts fail", async () => {
    state.url = "redis://localhost:6379";
    const redis = await import("../../src/config/redis");
    state.clients.forEach((client) =>
      client.connect.mockRejectedValue(new Error("offline")),
    );

    await expect(redis.connectRedis()).resolves.toBe(false);
    state.clients[0].status = "end";
    await redis.closeRedis();
    expect(state.clients[0].disconnect).toHaveBeenCalledOnce();
  });
});
