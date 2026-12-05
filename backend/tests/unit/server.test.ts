import { beforeEach, describe, expect, it, vi } from "vitest";

const serverState = vi.hoisted(() => ({
  listen: vi.fn(),
  once: vi.fn(),
  removeListener: vi.fn(),
  connectRedis: vi.fn(),
  closeRedis: vi.fn(),
  closeDatabasePool: vi.fn(),
  initSocket: vi.fn(),
  closeSocket: vi.fn(),
}));

vi.mock("http", () => ({
  default: {
    createServer: vi.fn(() => ({
      listen: serverState.listen,
      once: serverState.once,
      removeListener: serverState.removeListener,
      listening: false,
    })),
  },
}));

vi.mock("../../src/app", () => ({ default: {} }));
vi.mock("../../src/socket", () => ({
  initSocket: serverState.initSocket,
  closeSocket: serverState.closeSocket,
}));
vi.mock("../../src/config/redis", () => ({
  connectRedis: serverState.connectRedis,
  closeRedis: serverState.closeRedis,
}));
vi.mock("../../src/db", () => ({
  closeDatabasePool: serverState.closeDatabasePool,
}));
vi.mock("../../src/config/env", () => ({ ENV: { PORT: "3456" } }));

describe("server lifecycle", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    serverState.connectRedis.mockResolvedValue(false);
    serverState.listen.mockImplementation((_port, callback) => callback());
  });

  it("initializes Redis and Socket.IO before listening", async () => {
    const { startServer } = await import("../../src/server");
    await startServer();

    expect(serverState.connectRedis).toHaveBeenCalledOnce();
    expect(serverState.initSocket).toHaveBeenCalledOnce();
    expect(serverState.listen).toHaveBeenCalledWith(3456, expect.any(Function));
  });

  it("closes Socket.IO, Redis, and PostgreSQL on shutdown", async () => {
    const { shutdownServer } = await import("../../src/server");
    await shutdownServer("SIGTERM");

    expect(serverState.closeSocket).toHaveBeenCalledOnce();
    expect(serverState.closeRedis).toHaveBeenCalledOnce();
    expect(serverState.closeDatabasePool).toHaveBeenCalledOnce();
  });
});
