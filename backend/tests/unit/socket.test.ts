import type { Server as HttpServer } from "http";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  io: null as Record<string, ReturnType<typeof vi.fn>> | null,
  middleware: null as
    | ((socket: {
        handshake: { auth: { token?: string } };
        data: Record<string, unknown>;
      }, next: (error?: Error) => void) => void)
    | null,
  connectionHandler: null as ((socket: unknown) => void) | null,
  socketHandlers: {} as Record<string, (payload?: unknown) => void>,
  verifyToken: vi.fn(),
  isUserConversationMember: vi.fn(),
  getUserById: vi.fn(),
  addUserSocket: vi.fn(),
  removeUserSocket: vi.fn(),
  getTypingUsers: vi.fn(),
  setTypingUser: vi.fn(),
  publisher: null as { status: string } | null,
  subscriber: null as { status: string } | null,
}));

vi.mock("socket.io", () => ({
  Server: vi.fn(function () {
    const io = {
      adapter: vi.fn(),
      use: vi.fn((handler) => {
        state.middleware = handler;
      }),
      on: vi.fn((event, handler) => {
        if (event === "connection") state.connectionHandler = handler;
      }),
      to: vi.fn(() => ({ emit: vi.fn() })),
      close: vi.fn((callback) => callback()),
    };
    state.io = io;
    return io;
  }),
}));

vi.mock("@clerk/backend", () => ({
  verifyToken: state.verifyToken,
}));
vi.mock("@socket.io/redis-adapter", () => ({
  createAdapter: vi.fn(() => "redis-adapter"),
}));

vi.mock("../../src/config/env", () => ({
  ENV: {
    FRONTEND_URL: "http://localhost:5173",
    CLERK_SECRET_KEY: "test-secret",
  },
}));

vi.mock("../../src/config/redis", () => ({
  get redisPublisher() {
    return state.publisher;
  },
  get redisSubscriber() {
    return state.subscriber;
  },
}));

vi.mock("../../src/db/queries", () => ({
  getUserById: state.getUserById,
  isUserConversationMember: state.isUserConversationMember,
}));

vi.mock("../../src/services/presence", () => ({
  addUserSocket: state.addUserSocket,
  removeUserSocket: state.removeUserSocket,
}));

vi.mock("../../src/services/typing", () => ({
  getTypingUsers: state.getTypingUsers,
  setTypingUser: state.setTypingUser,
}));

import { getIo, initSocket } from "../../src/socket";

const createSocket = () => ({
  id: "socket-1",
  connected: true,
  data: { userId: "user-1" },
  handshake: { auth: { token: "jwt" } },
  on: vi.fn((event: string, handler: (payload?: unknown) => void) => {
    state.socketHandlers[event] = handler;
  }),
  join: vi.fn(),
  leave: vi.fn(),
});

beforeEach(() => {
  vi.clearAllMocks();
  state.middleware = null;
  state.connectionHandler = null;
  state.socketHandlers = {};
  state.publisher = null;
  state.subscriber = null;
  state.verifyToken.mockResolvedValue({ sub: "user-1" });
  state.isUserConversationMember.mockResolvedValue(true);
  state.getUserById.mockResolvedValue({ name: "Arman" });
  state.getTypingUsers.mockResolvedValue([{ userId: "user-1", userName: "Arman" }]);
});

describe("Socket.IO authorization and presence", () => {
  it("authenticates connections with a Clerk session token", async () => {
    initSocket({} as HttpServer);
    const socket = createSocket();
    const next = vi.fn();

    state.middleware?.(socket, next);
    await vi.waitFor(() => expect(next).toHaveBeenCalledWith());

    expect(state.verifyToken).toHaveBeenCalledWith("jwt", {
      secretKey: "test-secret",
    });
    expect(socket.data.userId).toBe("user-1");
  });

  it("installs the Redis adapter when publisher and subscriber are ready", async () => {
    state.publisher = { status: "ready" };
    state.subscriber = { status: "ready" };
    const io = initSocket({} as HttpServer);

    expect(io.adapter).toHaveBeenCalledWith("redis-adapter");
  });

  it("rejects sockets without a valid Clerk token", async () => {
    initSocket({} as HttpServer);
    const socket = createSocket();
    socket.handshake.auth.token = "";
    const next = vi.fn();

    state.middleware?.(socket, next);
    await vi.waitFor(() =>
      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({ message: "Unauthorized" }),
      ),
    );
    expect(state.verifyToken).not.toHaveBeenCalled();
  });

  it("allows room joins only for conversation members", async () => {
    initSocket({} as HttpServer);
    const socket = createSocket();
    state.connectionHandler?.(socket);

    state.socketHandlers.join("conversation-1");
    await vi.waitFor(() => expect(socket.join).toHaveBeenCalledWith("conversation-1"));

    socket.join.mockClear();
    state.isUserConversationMember.mockResolvedValue(false);
    state.socketHandlers.join("conversation-2");
    await vi.waitFor(() =>
      expect(state.isUserConversationMember).toHaveBeenCalledWith(
        "conversation-2",
        "user-1",
      ),
    );
    expect(socket.join).not.toHaveBeenCalled();
    state.socketHandlers.disconnect();
  });

  it("tracks socket presence and only broadcasts authorized typing state", async () => {
    initSocket({} as HttpServer);
    const socket = createSocket();
    state.connectionHandler?.(socket);
    expect(state.addUserSocket).toHaveBeenCalledWith("user-1", "socket-1");

    state.socketHandlers.typing({
      conversationId: "conversation-1",
      userId: "another-user",
      isTyping: true,
    });
    await vi.waitFor(() =>
      expect(state.setTypingUser).toHaveBeenCalledWith(
        "conversation-1",
        { userId: "user-1", userName: "Arman" },
        true,
      ),
    );
    expect(state.io?.to).toHaveBeenCalledWith("conversation-1");

    state.socketHandlers.disconnect();
    expect(state.removeUserSocket).toHaveBeenCalledWith("user-1", "socket-1");
  });

  it("returns io for initialized sockets and throws before initialization", async () => {
    const io = initSocket({} as HttpServer);
    expect(getIo()).toBe(io);

    vi.resetModules();
    const socketModule = await import("../../src/socket");
    expect(() => socketModule.getIo()).toThrow("Socket.IO not initialized");
  });
});
