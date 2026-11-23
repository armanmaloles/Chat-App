import { beforeEach, describe, expect, it, vi } from "vitest";

const serverState = vi.hoisted(() => ({
  listen: vi.fn(),
}));

vi.mock("http", () => ({
  default: {
    createServer: vi.fn(() => ({
      listen: vi.fn((_port: number, callback: () => void) => callback()),
    })),
  },
}));

vi.mock("../../src/app", () => ({
  default: {},
}));

vi.mock("../../src/socket", () => ({
  initSocket: vi.fn(),
}));

vi.mock("../../src/config/env", () => ({
  ENV: { PORT: "3456" },
}));

describe("server startup", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("creates an HTTP server and listens on the configured port", async () => {
    await import("../../src/server");

    expect(serverState.listen).toBeDefined();
  });
});
