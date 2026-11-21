import type { Express } from "express";
import { vi } from "vitest";
import { queryMocks } from "./queryMocks";

export { queryMocks };

vi.mock("../../../src/db/queries", async () => {
  return (await import("./queryMocks")).queryMocks;
});

vi.mock("@clerk/express", () => {
  const attachTestAuth = (
    req: { auth?: { userId: string } },
    _res: unknown,
    next: () => void,
  ) => {
    req.auth = { userId: "api-test-user" };
    next();
  };

  return {
    clerkMiddleware: () => attachTestAuth,
    requireAuth: attachTestAuth,
    UnauthorizedError: class UnauthorizedError extends Error {},
  };
});

export async function loadApp(): Promise<Express> {
  return (await import("../../../src/app")).default;
}
