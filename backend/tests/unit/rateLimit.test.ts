import type { NextFunction, Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
});
