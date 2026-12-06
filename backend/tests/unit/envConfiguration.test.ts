import { afterEach, describe, expect, it, vi } from "vitest";

describe("environment configuration", () => {
  const originalPort = process.env.PORT;

  afterEach(() => {
    if (originalPort === undefined) delete process.env.PORT;
    else process.env.PORT = originalPort;
    vi.resetModules();
  });

  it("reports invalid environment values with their variable names", async () => {
    vi.resetModules();
    process.env.PORT = "not-a-port";

    await expect(import("../../src/config/env")).rejects.toThrow(
      "Invalid environment variables: PORT: PORT must be a whole number",
    );
  });
});
