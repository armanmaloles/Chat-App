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
import { getIo } from "../../src/socket";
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
vi.mock("../../src/socket", () => ({ getIo: vi.fn() }));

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
  vi.mocked(getIo).mockReturnValue({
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

  it("uses the authenticated user and broadcasts the existing typing event", async () => {
    const response = createResponse();
    const io = getIo();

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
