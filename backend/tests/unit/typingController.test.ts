import type { Request, Response } from "express";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  getTypingStatusHandler,
  setTypingStatusHandler,
} from "../../src/controllers/typingController";
import { getUserById } from "../../src/db/queries";
import { getIo } from "../../src/socket";

vi.mock("../../src/db/queries", () => ({
  getUserById: vi.fn(),
}));

vi.mock("../../src/socket", () => ({
  getIo: vi.fn(),
}));

const createRequest = (overrides: Record<string, unknown> = {}) =>
  ({ params: {}, body: {}, ...overrides }) as unknown as Request;

const createResponse = () =>
  ({
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  }) as unknown as Response;

beforeEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("typing status handlers", () => {
  it("requires a conversation and user ID to set typing status", async () => {
    const response = createResponse();

    await setTypingStatusHandler(createRequest({ body: { isTyping: true } }), response);

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({
      error: "Missing conversationId or userId",
    });
    expect(getUserById).not.toHaveBeenCalled();
  });

  it("sets and broadcasts typing status using the authenticated user", async () => {
    const socket = { to: vi.fn().mockReturnThis(), emit: vi.fn() };
    vi.mocked(getUserById).mockResolvedValue({ name: "Arman" } as never);
    vi.mocked(getIo).mockReturnValue(socket as never);
    const response = createResponse();

    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: ["conversation-typing"] },
        auth: { userId: "auth-user" },
        body: { userId: "body-user", isTyping: true },
      }),
      response,
    );

    expect(getUserById).toHaveBeenCalledWith("auth-user");
    expect(socket.to).toHaveBeenCalledWith("conversation-typing");
    expect(socket.emit).toHaveBeenCalledWith("typing.updated", [
      { userId: "auth-user", userName: "Arman" },
    ]);
    expect(response.status).toHaveBeenCalledWith(200);
  });

  it("uses email or Unknown when the user has no name", async () => {
    const socket = { to: vi.fn().mockReturnThis(), emit: vi.fn() };
    vi.mocked(getUserById).mockResolvedValue({ email: "person@example.com" } as never);
    vi.mocked(getIo).mockReturnValue(socket as never);
    const response = createResponse();

    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-email" },
        body: { userId: ["email-user"], isTyping: true },
      }),
      response,
    );

    expect(socket.emit).toHaveBeenCalledWith("typing.updated", [
      { userId: "email-user", userName: "person@example.com" },
    ]);

    vi.mocked(getUserById).mockResolvedValue(undefined as never);
    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-unknown" },
        body: { userId: "unknown-user", isTyping: true },
      }),
      createResponse(),
    );
    expect(socket.emit).toHaveBeenLastCalledWith("typing.updated", [
      { userId: "unknown-user", userName: "Unknown" },
    ]);
  });

  it("removes typing status when the user stops typing", async () => {
    const socket = { to: vi.fn().mockReturnThis(), emit: vi.fn() };
    vi.mocked(getUserById).mockResolvedValue({ name: "Arman" } as never);
    vi.mocked(getIo).mockReturnValue(socket as never);
    const request = (isTyping: boolean) =>
      createRequest({
        params: { conversationId: "conversation-stop" },
        body: { userId: "user-stop", isTyping },
      });

    await setTypingStatusHandler(request(true), createResponse());
    await setTypingStatusHandler(request(false), createResponse());

    expect(socket.emit).toHaveBeenLastCalledWith("typing.updated", []);
  });

  it("still succeeds when sockets have not been initialized", async () => {
    vi.mocked(getUserById).mockResolvedValue({ name: "Arman" } as never);
    vi.mocked(getIo).mockImplementation(() => {
      throw new Error("socket unavailable");
    });
    const response = createResponse();

    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-no-socket" },
        body: { userId: "user-no-socket", isTyping: true },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({ ok: true });
  });

  it("returns 500 if user lookup fails", async () => {
    vi.mocked(getUserById).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-error" },
        body: { userId: "user-error", isTyping: true },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      error: "Failed to update typing status",
    });
  });

  it("requires a conversation ID to read typing status", async () => {
    const response = createResponse();

    await getTypingStatusHandler(createRequest(), response);

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({ error: "Missing conversationId" });
  });

  it("returns current typing users for a conversation", async () => {
    vi.mocked(getUserById).mockResolvedValue({ name: "Arman" } as never);
    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-list" },
        body: { userId: "user-list", isTyping: true },
      }),
      createResponse(),
    );
    const response = createResponse();

    await getTypingStatusHandler(
      createRequest({ params: { conversationId: ["conversation-list"] } }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith([
      { userId: "user-list", userName: "Arman" },
    ]);
  });

  it("keeps the request successful if broadcasting cleanup fails", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("clock unavailable");
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(getUserById).mockResolvedValue({ name: "Arman" } as never);
    const response = createResponse();

    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-cleanup-error" },
        body: { userId: "user-cleanup-error", isTyping: true },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith({ ok: true });
  });

  it("returns 500 if reading typing status fails", async () => {
    vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("clock unavailable");
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await getTypingStatusHandler(
      createRequest({ params: { conversationId: "conversation-read-error" } }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      error: "Failed to fetch typing status",
    });
  });

  it("expires stale typing status after five seconds", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    vi.mocked(getUserById).mockResolvedValue({ name: "Arman" } as never);
    const setResponse = createResponse();

    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-expiry" },
        body: { userId: "user-expiry", isTyping: true },
      }),
      setResponse,
    );

    vi.setSystemTime(new Date("2026-01-01T00:00:05.001Z"));
    const response = createResponse();
    await getTypingStatusHandler(
      createRequest({ params: { conversationId: "conversation-expiry" } }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith([]);
  });
});
