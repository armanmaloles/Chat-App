import type { Express } from "express";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loadApp, queryMocks } from "./fixtures";

describe("typing API", () => {
  let app: Express;

  beforeAll(async () => {
    app = await loadApp();
  });

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("sets, reads, and clears typing status", async () => {
    queryMocks.getUserById.mockResolvedValue({ name: "Test User" });

    const initialResponse = await request(app).get(
      "/api/conversations/conversation-typing/typing",
    );
    const setResponse = await request(app)
      .post("/api/conversations/conversation-typing/typing")
      .send({ isTyping: true });
    const activeResponse = await request(app).get(
      "/api/conversations/conversation-typing/typing",
    );
    const clearResponse = await request(app)
      .post("/api/conversations/conversation-typing/typing")
      .send({ isTyping: false });
    const clearedResponse = await request(app).get(
      "/api/conversations/conversation-typing/typing",
    );

    expect(initialResponse.status).toBe(200);
    expect(initialResponse.body).toEqual([]);
    expect(setResponse.status).toBe(200);
    expect(setResponse.body).toEqual({ ok: true });
    expect(activeResponse.body).toEqual([
      { userId: "api-test-user", userName: "Test User" },
    ]);
    expect(clearResponse.status).toBe(200);
    expect(clearedResponse.body).toEqual([]);
  });
});
