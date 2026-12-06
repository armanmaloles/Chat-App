import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const serverState = vi.hoisted(() => ({
  listen: vi.fn(),
  once: vi.fn((event: string, handler: (error?: Error) => void) => {
    if (event === "error") serverState.errorHandler = handler;
  }),
  removeListener: vi.fn(),
  close: vi.fn(),
  listening: false,
  errorHandler: null as ((error?: Error) => void) | null,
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
      close: serverState.close,
      get listening() {
        return serverState.listening;
      },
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
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    serverState.listening = false;
    serverState.errorHandler = null;
    serverState.connectRedis.mockResolvedValue(false);
    serverState.listen.mockImplementation((_port, callback) => callback());
    serverState.close.mockImplementation((callback) => callback());
    serverState.closeSocket.mockResolvedValue(undefined);
    serverState.closeRedis.mockResolvedValue(undefined);
    serverState.closeDatabasePool.mockResolvedValue(undefined);
    process.exitCode = 0;
  });

  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    process.exitCode = 0;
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

  it("rejects startup when the HTTP listener fails", async () => {
    const error = new Error("port unavailable");
    serverState.listen.mockImplementation(() => serverState.errorHandler?.(error));
    const { startServer } = await import("../../src/server");

    await expect(startServer()).rejects.toBe(error);
    expect(serverState.once).toHaveBeenCalledWith(
      "error",
      expect.any(Function),
    );
    expect(serverState.removeListener).not.toHaveBeenCalled();
  });

  it("continues shutdown after socket, HTTP, and connection cleanup failures", async () => {
    const socketError = new Error("socket close failed");
    const httpError = new Error("http close failed");
    const redisError = new Error("redis close failed");
    const databaseError = new Error("database close failed");
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    serverState.listening = true;
    serverState.closeSocket.mockRejectedValue(socketError);
    serverState.close.mockImplementation((callback) => callback(httpError));
    serverState.closeRedis.mockRejectedValue(redisError);
    serverState.closeDatabasePool.mockRejectedValue(databaseError);
    const { shutdownServer } = await import("../../src/server");

    await shutdownServer("SIGTERM");
    await shutdownServer("SIGTERM");

    expect(serverState.closeSocket).toHaveBeenCalledOnce();
    expect(serverState.close).toHaveBeenCalledOnce();
    expect(serverState.closeRedis).toHaveBeenCalledOnce();
    expect(serverState.closeDatabasePool).toHaveBeenCalledOnce();
    expect(consoleError).toHaveBeenCalledWith(
      "Failed to close Socket.IO:",
      socketError,
    );
    expect(consoleError).toHaveBeenCalledWith(
      "Failed to close HTTP server:",
      httpError,
    );
    expect(consoleError).toHaveBeenCalledWith(
      "Failed to close application connection:",
      expect.any(Error),
    );
    expect(process.exitCode).toBe(1);
  });

  it("logs startup failures and shuts down when loaded outside the test environment", async () => {
    const startupError = new Error("Redis startup failed");
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const previousSigintListeners = process.listeners("SIGINT");
    const previousSigtermListeners = process.listeners("SIGTERM");
    process.env.NODE_ENV = "production";
    serverState.connectRedis.mockRejectedValue(startupError);

    await import("../../src/server");

    await vi.waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(
        "Server startup failed:",
        startupError,
      ),
    );
    await vi.waitFor(() =>
      expect(serverState.closeDatabasePool).toHaveBeenCalledOnce(),
    );
    const addedSigintListeners = process
      .listeners("SIGINT")
      .filter((listener) => !previousSigintListeners.includes(listener));
    const addedSigtermListeners = process
      .listeners("SIGTERM")
      .filter((listener) => !previousSigtermListeners.includes(listener));

    addedSigintListeners.forEach((listener) => listener.call(process));
    addedSigtermListeners.forEach((listener) => listener.call(process));
    addedSigintListeners.forEach((listener) =>
      process.removeListener("SIGINT", listener),
    );
    addedSigtermListeners.forEach((listener) =>
      process.removeListener("SIGTERM", listener),
    );
    expect(process.exitCode).toBe(1);
  });
});
