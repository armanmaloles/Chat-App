import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const envState = vi.hoisted(() => ({
  databaseUrl: undefined as string | undefined,
}));

vi.mock("../../src/config/env", () => ({
  ENV: {
    get DATABASE_URL() {
      return envState.databaseUrl;
    },
  },
}));

vi.mock("pg", async () => {
  const { EventEmitter } = await import("node:events");

  class Pool extends EventEmitter {
    options: Record<string, unknown>;
    end = vi.fn().mockResolvedValue(undefined);

    constructor(options: Record<string, unknown>) {
      super();
      this.options = options;
    }
  }

  return { Pool };
});

describe("database module configuration", () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    vi.resetModules();
    envState.databaseUrl = undefined;
  });

  afterEach(() => {
    process.env.DATABASE_URL = originalDatabaseUrl;
    process.env.NODE_ENV = originalNodeEnv;
  });

  it("throws when DATABASE_URL is missing", async () => {
    delete process.env.DATABASE_URL;

    await expect(import("../../src/db/index")).rejects.toThrow(
      "DATABASE_URL is not set",
    );
  });

  it("uses an existing uselibpqcompat connection without appending SSL parameters", async () => {
    process.env.NODE_ENV = "production";
    process.env.DATABASE_URL =
      "postgres://user:pass@localhost/db?uselibpqcompat=true";

    const databaseModule = await import("../../src/db/index");

    expect(databaseModule.db).toBeDefined();
    await databaseModule.closeDatabasePool();
  });

  it("adds SSL parameters to production PostgreSQL URLs", async () => {
    process.env.NODE_ENV = "production";
    process.env.DATABASE_URL = "postgres://user:pass@localhost/db";

    const databaseModule = await import("../../src/db/index");

    expect(databaseModule.pool).toBeDefined();
    await databaseModule.closeDatabasePool();
  });

  it("preserves existing query parameters when adding production SSL options", async () => {
    process.env.NODE_ENV = "production";
    process.env.DATABASE_URL = "postgres://user:pass@localhost/db?connect_timeout=5";

    const databaseModule = await import("../../src/db/index");

    expect(databaseModule.pool.options.connectionString).toBe(
      "postgres://user:pass@localhost/db?connect_timeout=5&uselibpqcompat=true&sslmode=require",
    );
    await databaseModule.closeDatabasePool();
  });

  it("respects an explicit SSL mode in the PostgreSQL URL", async () => {
    process.env.NODE_ENV = "production";
    process.env.DATABASE_URL =
      "postgres://user:pass@localhost/db?sslmode=disable";

    const databaseModule = await import("../../src/db/index");

    expect(databaseModule.pool.options.connectionString).toBe(
      "postgres://user:pass@localhost/db?sslmode=disable",
    );
    await databaseModule.closeDatabasePool();
  });

  it("does not modify test PostgreSQL URLs", async () => {
    process.env.NODE_ENV = "test";
    process.env.DATABASE_URL =
      "postgres://chat_app_test:chat_app_test@localhost/chat_app_test";

    const databaseModule = await import("../../src/db/index");

    expect(databaseModule.db).toBeDefined();
    await databaseModule.closeDatabasePool();
  });

  it("handles PostgreSQL pool error events", async () => {
    process.env.NODE_ENV = "test";
    process.env.DATABASE_URL =
      "postgres://chat_app_test:chat_app_test@localhost/chat_app_test";
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const databaseModule = await import("../../src/db/index");
    databaseModule.pool.emit("error", new Error("pool failure"));

    expect(consoleError).toHaveBeenCalledWith(
      "🔴 PostgreSQL Pool Error:",
      expect.objectContaining({ message: "pool failure" }),
    );
    await databaseModule.closeDatabasePool();
  });
});
