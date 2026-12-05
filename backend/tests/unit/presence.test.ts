import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  client: null as {
    status: string;
    pipeline: ReturnType<typeof vi.fn>;
    exists: ReturnType<typeof vi.fn>;
    scard: ReturnType<typeof vi.fn>;
  } | null,
}));

vi.mock("../../src/config/redis", () => ({
  get redisClient() {
    return state.client;
  },
}));

import {
  addUserSocket,
  clearHeartbeat,
  isUserActive,
  recordHeartbeat,
  removeUserSocket,
} from "../../src/services/presence";

beforeEach(() => {
  vi.useRealTimers();
  state.client = null;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("local presence fallback", () => {
  it("keeps a user online while another of their sockets remains connected", async () => {
    await addUserSocket("presence-multi-tab", "socket-a");
    await addUserSocket("presence-multi-tab", "socket-b");

    await removeUserSocket("presence-multi-tab", "socket-a");
    await expect(isUserActive("presence-multi-tab")).resolves.toBe(true);

    await removeUserSocket("presence-multi-tab", "socket-b");
    await expect(isUserActive("presence-multi-tab")).resolves.toBe(false);
  });

  it("expires a heartbeat and clears it immediately when activity is disabled", async () => {
    state.client = null;
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    await recordHeartbeat("presence-heartbeat");
    await expect(isUserActive("presence-heartbeat")).resolves.toBe(true);

    vi.advanceTimersByTime(45_001);
    await expect(isUserActive("presence-heartbeat")).resolves.toBe(false);

    await recordHeartbeat("presence-clear");
    await clearHeartbeat("presence-clear");
    await expect(isUserActive("presence-clear")).resolves.toBe(false);
  });

  it("falls back to local heartbeat state when Redis operations fail", async () => {
    state.client = {
      status: "ready",
      pipeline: vi.fn(() => {
        throw new Error("Redis unavailable");
      }),
      exists: vi.fn().mockRejectedValue(new Error("Redis unavailable")),
      scard: vi.fn().mockRejectedValue(new Error("Redis unavailable")),
    };
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await recordHeartbeat("presence-redis-failure");
    await expect(isUserActive("presence-redis-failure")).resolves.toBe(true);
    state.client = null;
  });
});
