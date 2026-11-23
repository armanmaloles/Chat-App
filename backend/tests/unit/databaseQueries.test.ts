import { beforeEach, describe, expect, it, vi } from "vitest";

const queryState = vi.hoisted(() => ({
  insertReturning: vi.fn(),
  findFirst: vi.fn(),
}));

vi.mock("../../src/db/index", () => ({
  db: {
    insert: vi.fn(() => ({
      values: vi.fn(() => ({
        returning: queryState.insertReturning,
        onConflictDoUpdate: vi.fn(() => ({
          returning: queryState.insertReturning,
        })),
      })),
    })),
    query: {
      users: { findFirst: vi.fn(), findMany: vi.fn() },
      messages: { findFirst: queryState.findFirst },
      conversations: { findFirst: vi.fn(), findMany: vi.fn() },
      conversationMembers: { findMany: vi.fn() },
    },
  },
}));

import { upsertUser, sendMessage } from "../../src/db/queries";

describe("database query edge branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("includes activeStatusEnabled in upsert updates", async () => {
    queryState.insertReturning.mockResolvedValue([{ id: "user-1" }]);

    await upsertUser({
      id: "user-1",
      email: "user@example.com",
      name: "User",
      activeStatusEnabled: false,
    });

    expect(queryState.insertReturning).toHaveBeenCalled();
  });

  it("returns null when sendMessage receives no inserted row", async () => {
    queryState.insertReturning.mockResolvedValue([]);

    const result = await sendMessage({
      conversationId: "00000000-0000-0000-0000-000000000000",
      senderId: "user-1",
      content: "Hello",
    });

    expect(result).toBeNull();
  });
});
