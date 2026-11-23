import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";

vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: Request, _res: Response, next: NextFunction) =>
    next(),
  requireAuth: () => (_req: Request, _res: Response, next: NextFunction) =>
    next(),
  UnauthorizedError: class UnauthorizedError extends Error {},
}));

import { UnauthorizedError } from "@clerk/express";
import { errorHandler } from "../../src/app";

describe("application error handler", () => {
  it("returns 401 for unauthorized errors", () => {
    const response = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    } as unknown as Response;
    const next = vi.fn();

    errorHandler(
      new UnauthorizedError(),
      {} as Request,
      response,
      next,
    );

    expect(response.status).toHaveBeenCalledWith(401);
    expect(response.json).toHaveBeenCalledWith({ error: "Unauthorized" });
    expect(next).not.toHaveBeenCalled();
  });

  it("passes other errors to the next error handler", () => {
    const error = new Error("Unexpected");
    const next = vi.fn();

    errorHandler(error, {} as Request, {} as Response, next);

    expect(next).toHaveBeenCalledWith(error);
  });
});
