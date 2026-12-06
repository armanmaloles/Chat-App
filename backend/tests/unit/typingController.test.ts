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
import {
  getUserById,
  isUserConversationMember,
} from "../../src/db/queries";
import { getIoIfInitialized } from "../../src/socket";
import { getTypingUsers, setTypingUser } from "../../src/services/typing";

const redisState = vi.hoisted(() => ({
  client: null as {
    status: string;
    pipeline: ReturnType<typeof vi.fn>;
    smembers: ReturnType<typeof vi.fn>;
  } | null,
}));

vi.mock("../../src/config/redis", () => ({
  get redisClient() {
    return redisState.client;
  },
}));
vi.mock("../../src/db/queries", () => ({
  getUserById: vi.fn(),
  isUserConversationMember: vi.fn(),
}));
vi.mock("../../src/socket", () => ({ getIoIfInitialized: vi.fn() }));

const createRequest = (overrides: Record<string, unknown> = {}) =>
  ({ params: {}, body: {}, ...overrides }) as unknown as Request;

const createResponse = () =>
  ({
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  }) as unknown as Response;

beforeEach(() => {
  vi.resetAllMocks();
  redisState.client = null;
  vi.mocked(isUserConversationMember).mockResolvedValue(true);
  vi.mocked(getUserById).mockResolvedValue({ name: "Arman" } as never);
  vi.mocked(getIoIfInitialized).mockReturnValue({
    to: vi.fn().mockReturnThis(),
    emit: vi.fn(),
  } as never);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("typing status handlers", () => {
  it("requires authentication and conversation membership", async () => {
    const unauthenticated = createResponse();
    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-auth" },
        body: { isTyping: true },
      }),
      unauthenticated,
    );
    expect(unauthenticated.status).toHaveBeenCalledWith(401);

    vi.mocked(isUserConversationMember).mockResolvedValue(false);
    const outsider = createResponse();
    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-outsider" },
        auth: { userId: "outsider" },
        body: { isTyping: true },
      }),
      outsider,
    );
    expect(outsider.status).toHaveBeenCalledWith(403);
    expect(getUserById).not.toHaveBeenCalled();
  });

  it("rejects requests without a conversation identifier", async () => {
    const response = createResponse();

    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: [] },
        auth: { userId: "auth-user" },
        body: { isTyping: true },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(401);
    expect(isUserConversationMember).not.toHaveBeenCalled();
  });

  it("uses the authenticated user and broadcasts the existing typing event", async () => {
    const response = createResponse();
    const io = {
      to: vi.fn().mockReturnThis(),
      emit: vi.fn(),
    };
    vi.mocked(getIoIfInitialized).mockReturnValue(io as never);

    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-auth-user" },
        auth: { userId: "auth-user" },
        body: { userId: "auth-user", isTyping: true },
      }),
      response,
    );

    expect(getUserById).toHaveBeenCalledWith("auth-user");
    expect(io.to).toHaveBeenCalledWith("conversation-auth-user");
    expect(io.emit).toHaveBeenCalledWith("typing.updated", [
      { userId: "auth-user", userName: "Arman" },
    ]);
    expect(response.status).toHaveBeenCalledWith(200);
  });

  it("updates typing status without broadcasting when Socket.IO is unavailable", async () => {
    vi.mocked(getIoIfInitialized).mockReturnValue(null);
    const response = createResponse();

    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-no-socket" },
        auth: { userId: "auth-user" },
        body: { isTyping: true },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(200);
  });

  it("continues after a typing broadcast fails", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    vi.mocked(getIoIfInitialized).mockReturnValue({
      to: vi.fn(() => {
        throw new Error("socket unavailable");
      }),
    } as never);
    const response = createResponse();

    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-broadcast-error" },
        auth: { userId: "auth-user" },
        body: { isTyping: true },
      }),
      response,
    );

    expect(consoleError).toHaveBeenCalledWith(
      "Failed to broadcast typing status:",
      expect.objectContaining({ message: "socket unavailable" }),
    );
    expect(response.status).toHaveBeenCalledWith(200);
  });

  it("returns an error when membership lookup fails during a typing update", async () => {
    vi.mocked(isUserConversationMember).mockRejectedValue(
      new Error("database down"),
    );
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const response = createResponse();

    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-membership-error" },
        auth: { userId: "auth-user" },
        body: { isTyping: true },
      }),
      response,
    );

    expect(consoleError).toHaveBeenCalledWith(
      "Set typing status error:",
      expect.objectContaining({ message: "database down" }),
    );
    expect(response.status).toHaveBeenCalledWith(500);
  });

  it("uses email or a generic name when a user has no display name", async () => {
    vi.mocked(getUserById).mockResolvedValueOnce({ email: "ada@example.com" } as never);
    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-email-name" },
        auth: { userId: "email-user" },
        body: { isTyping: true },
      }),
      createResponse(),
    );
    expect(await getTypingUsers("conversation-email-name")).toEqual([
      { userId: "email-user", userName: "ada@example.com" },
    ]);

    vi.mocked(getUserById).mockResolvedValueOnce(undefined as never);
    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-unknown-name" },
        auth: { userId: "unknown-user" },
        body: { isTyping: true },
      }),
      createResponse(),
    );
    expect(await getTypingUsers("conversation-unknown-name")).toEqual([
      { userId: "unknown-user", userName: "Unknown" },
    ]);
  });

  it("rejects attempts to set typing status for another user", async () => {
    const response = createResponse();

    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-spoof" },
        auth: { userId: "auth-user" },
        body: { userId: "another-user", isTyping: true },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(403);
    expect(await getTypingUsers("conversation-spoof")).toEqual([]);
  });

  it("returns current status only to authenticated conversation members", async () => {
    await setTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-read" },
        auth: { userId: "user-1" },
        body: { isTyping: true },
      }),
      createResponse(),
    );
    const response = createResponse();

    await getTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-read" },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith([
      { userId: "user-1", userName: "Arman" },
    ]);
  });

  it("rejects unauthenticated and non-member typing status reads", async () => {
    const unauthenticated = createResponse();
    await getTypingStatusHandler(
      createRequest({ params: { conversationId: "conversation-read-auth" } }),
      unauthenticated,
    );
    expect(unauthenticated.status).toHaveBeenCalledWith(401);

    vi.mocked(isUserConversationMember).mockResolvedValue(false);
    const forbidden = createResponse();
    await getTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-read-forbidden" },
        auth: { userId: "outsider" },
      }),
      forbidden,
    );
    expect(forbidden.status).toHaveBeenCalledWith(403);
  });

  it("returns an error when membership lookup fails during a typing read", async () => {
    vi.mocked(isUserConversationMember).mockRejectedValue(
      new Error("database down"),
    );
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const response = createResponse();

    await getTypingStatusHandler(
      createRequest({
        params: { conversationId: "conversation-read-error" },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(consoleError).toHaveBeenCalledWith(
      "Get typing status error:",
      expect.objectContaining({ message: "database down" }),
    );
    expect(response.status).toHaveBeenCalledWith(500);
  });

  it("expires typing state and keeps conversation statuses separate", async () => {
    vi.useFakeTimers();
    const firstConversation = "conversation-expiry-a";
    const secondConversation = "conversation-expiry-b";
    await setTypingUser(firstConversation, { userId: "user-1", userName: "One" }, true);
    await setTypingUser(secondConversation, { userId: "user-1", userName: "One" }, true);

    expect(await getTypingUsers(firstConversation)).toEqual([
      { userId: "user-1", userName: "One" },
    ]);
    expect(await getTypingUsers(secondConversation)).toEqual([
      { userId: "user-1", userName: "One" },
    ]);

    vi.advanceTimersByTime(5001);
    expect(await getTypingUsers(firstConversation)).toEqual([]);
    expect(await getTypingUsers(secondConversation)).toEqual([]);
  });

  it("uses local typing state when Redis becomes unavailable", async () => {
    redisState.client = {
      status: "ready",
      pipeline: vi.fn(() => {
        throw new Error("Redis unavailable");
      }),
      smembers: vi.fn().mockRejectedValue(new Error("Redis unavailable")),
    };
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await setTypingUser(
      "conversation-redis-failure",
      { userId: "user-redis-failure", userName: "Fallback" },
      true,
    );
    await expect(getTypingUsers("conversation-redis-failure")).resolves.toEqual([
      { userId: "user-redis-failure", userName: "Fallback" },
    ]);
  });
});
