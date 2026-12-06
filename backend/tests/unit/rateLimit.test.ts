import type { NextFunction, Request, Response } from "express";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { RateLimiterMemory, RateLimiterRedis } from "rate-limiter-flexible";

const state = vi.hoisted(() => ({
  client: null as { status: string } | null,
}));

vi.mock("../../src/config/redis", () => ({
  get redisClient() {
    return state.client;
  },
}));

import {
  createRateLimit,
  messageRequestRateLimit,
  uploadBodyRateLimit,
} from "../../src/middleware/rateLimit";

beforeEach(() => {
  state.client = null;
});

afterEach(() => {
  vi.restoreAllMocks();
});

const createRequest = (overrides: Record<string, unknown> = {}) =>
  ({
    ip: "127.0.0.1",
    socket: { remoteAddress: "127.0.0.1" },
    ...overrides,
  }) as unknown as Request;

const createResponse = () =>
  ({
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  }) as unknown as Response;

describe("rate limiting", () => {
  it("uses the local insurance limiter when Redis is unavailable", async () => {
    state.client = { status: "end" };
    const middleware = createRateLimit({
      points: 2,
      duration: 60,
      keyPrefix: "test:redis-outage-rate-limit",
      message: "Too many requests",
    });
    const next = vi.fn() as NextFunction;

    middleware(createRequest({ auth: { userId: "user-redis-fallback" } }), createResponse(), next);
    await vi.waitFor(() => expect(next).toHaveBeenCalledOnce());
    state.client = null;
  });

  it("keys authenticated users by user ID and returns HTTP 429 on excess", async () => {
    const middleware = createRateLimit({
      points: 1,
      duration: 60,
      keyPrefix: "test:user-rate-limit",
      message: "Too many requests",
    });
    const next = vi.fn() as NextFunction;

    middleware(createRequest({ auth: { userId: "user-1" } }), createResponse(), next);
    await vi.waitFor(() => expect(next).toHaveBeenCalledOnce());

    const response = createResponse();
    middleware(createRequest({ auth: { userId: "user-1" } }), response, next);
    await vi.waitFor(() =>
      expect(response.status).toHaveBeenCalledWith(429),
    );
    expect(response.json).toHaveBeenCalledWith({ error: "Too many requests" });
  });

  it("uses the client IP for requests without an authenticated user", async () => {
    const middleware = createRateLimit({
      points: 1,
      duration: 60,
      keyPrefix: "test:ip-rate-limit",
      message: "Too many requests",
    });
    const next = vi.fn() as NextFunction;

    middleware(createRequest(), createResponse(), next);
    await vi.waitFor(() => expect(next).toHaveBeenCalledOnce());
    const response = createResponse();
    middleware(createRequest(), response, next);

    await vi.waitFor(() => expect(response.status).toHaveBeenCalledWith(429));
  });

  it("applies a stricter upload limit while allowing non-POST message reads", async () => {
    const next = vi.fn() as NextFunction;
    messageRequestRateLimit(
      createRequest({ method: "GET" }),
      createResponse(),
      next,
    );
    expect(next).toHaveBeenCalledOnce();

    const uploadRequest = createRequest({
      method: "POST",
      auth: { userId: "user-upload-limit-test" },
      body: { attachments: [{}] },
    });
    const uploadResponse = createResponse();
    for (let requestNumber = 0; requestNumber < 10; requestNumber += 1) {
      uploadBodyRateLimit(uploadRequest, uploadResponse, next);
      await vi.waitFor(() =>
        expect(next).toHaveBeenCalledTimes(requestNumber + 2),
      );
    }

    uploadBodyRateLimit(uploadRequest, uploadResponse, next);
    await vi.waitFor(() => expect(uploadResponse.status).toHaveBeenCalledWith(429));
  });

  it("falls back to memory when Redis fails and returns 429 when the fallback is exhausted", async () => {
    const options = {
      points: 1,
      duration: 60,
      keyPrefix: "test:redis-error-fallback",
      message: "Too many requests",
    };
    const memoryLimiter = createRateLimit(options);
    const next = vi.fn() as NextFunction;

    memoryLimiter(createRequest({ auth: { userId: "user-1" } }), createResponse(), next);
    await vi.waitFor(() => expect(next).toHaveBeenCalledOnce());

    state.client = { status: "ready" };
    vi.spyOn(RateLimiterRedis.prototype, "consume").mockRejectedValue(
      new Error("Redis unavailable"),
    );
    const redisLimiter = createRateLimit(options);
    const response = createResponse();

    redisLimiter(
      createRequest({ auth: { userId: "user-1" } }),
      response,
      next,
    );

    await vi.waitFor(() => expect(response.status).toHaveBeenCalledWith(429));
    expect(response.json).toHaveBeenCalledWith({ error: "Too many requests" });
  });

  it("continues through the memory fallback after a Redis error", async () => {
    state.client = { status: "ready" };
    vi.spyOn(RateLimiterRedis.prototype, "consume").mockRejectedValue(
      new Error("Redis unavailable"),
    );
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const middleware = createRateLimit({
      points: 2,
      duration: 60,
      keyPrefix: "test:redis-error-memory-success",
      message: "Too many requests",
    });
    const next = vi.fn() as NextFunction;

    middleware(createRequest(), createResponse(), next);

    await vi.waitFor(() => expect(next).toHaveBeenCalledOnce());
    expect(consoleError).toHaveBeenCalledWith(
      "[RateLimit] Limiter error:",
      "Redis unavailable",
    );
  });

  it("logs sanitized limiter failures and continues if the memory fallback also fails", async () => {
    state.client = { status: "ready" };
    const options = {
      points: 2,
      duration: 60,
      keyPrefix: "test:limiter-errors",
      message: "Too many requests",
    };
    vi.spyOn(RateLimiterRedis.prototype, "consume").mockRejectedValue(
      new Error("Redis unavailable"),
    );
    vi.spyOn(RateLimiterMemory.prototype, "consume").mockRejectedValue(
      new Error("redis://user:pass@localhost:6379 is unavailable"),
    );
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const middleware = createRateLimit(options);
    const next = vi.fn() as NextFunction;

    middleware(
      createRequest({
        ip: undefined,
        socket: { remoteAddress: undefined },
      }),
      createResponse(),
      next,
    );

    await vi.waitFor(() => expect(next).toHaveBeenCalledOnce());
    expect(consoleError).toHaveBeenCalledWith(
      "[RateLimit] Limiter error:",
      "Redis unavailable",
    );
    expect(consoleError).toHaveBeenCalledWith(
      "[RateLimit] Limiter error:",
      "redis://[redacted]@localhost:6379 is unavailable",
    );
  });

  it("applies the message limiter to POST and bypasses upload limits without attachments", async () => {
    const next = vi.fn() as NextFunction;
    messageRequestRateLimit(
      createRequest({ method: "POST" }),
      createResponse(),
      next,
    );
    await vi.waitFor(() => expect(next).toHaveBeenCalledOnce());

    const uploadNext = vi.fn() as NextFunction;
    uploadBodyRateLimit(
      createRequest({ body: { content: "plain text" } }),
      createResponse(),
      uploadNext,
    );
    expect(uploadNext).toHaveBeenCalledOnce();
  });
});
