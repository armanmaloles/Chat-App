import type { Server as HttpServer } from "http";
import { beforeEach, describe, expect, it, vi } from "vitest";

const socketState = vi.hoisted(() => ({
  handlers: {} as Record<string, (payload?: unknown) => void>,
  io: null as {
    on: ReturnType<typeof vi.fn>;
    to: ReturnType<typeof vi.fn>;
  } | null,
}));

vi.mock("socket.io", () => ({
  Server: vi.fn(function () {
    const io = {
      on: vi.fn((event: string, handler: (socket: unknown) => void) => {
        if (event === "connection") {
          const socket = {
            on: vi.fn((socketEvent: string, socketHandler: (payload?: unknown) => void) => {
              socketState.handlers[socketEvent] = socketHandler;
            }),
            join: vi.fn(),
            leave: vi.fn(),
          };
          handler(socket);
        }
      }),
      to: vi.fn(() => ({ emit: vi.fn() })),
    };
    socketState.io = io;
    return io;
  }),
}));

vi.mock("../../src/config/env", () => ({
  ENV: { FRONTEND_URL: "http://localhost:5173" },
}));

import { getIo, initSocket } from "../../src/socket";

describe("Socket.IO helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    socketState.handlers = {};
  });

  it("initializes the server and registers join and leave handlers", () => {
    const io = initSocket({} as HttpServer);

    expect(io).toBe(socketState.io);
    socketState.handlers.join("conversation-1");
    socketState.handlers.leave("conversation-1");
  });

  it("returns io for initialized sockets", () => {
    const io = initSocket({} as HttpServer);
    expect(getIo()).toBe(io);
  });

  it("ignores join and leave payloads that are not strings", () => {
    initSocket({} as HttpServer);

    socketState.handlers.join(undefined);
    socketState.handlers.leave({ room: "conversation-1" });
  });

  it("broadcasts typing updates when a conversation is present", () => {
    initSocket({} as HttpServer);

    socketState.handlers.typing({
      conversationId: "conversation-1",
      userId: "user-1",
      isTyping: true,
    });

    expect(socketState.io?.to).toHaveBeenCalledWith("conversation-1");
  });

  it("ignores typing updates without a conversation", () => {
    initSocket({} as HttpServer);

    socketState.handlers.typing({});
    socketState.handlers.typing(undefined);
  });

  it("throws when getIo is called before socket initialization", async () => {
    vi.resetModules();
    const socketModule = await import("../../src/socket");

    expect(() => socketModule.getIo()).toThrow(
      "Socket.IO not initialized",
    );
  });
});
