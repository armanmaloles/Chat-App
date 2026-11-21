import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import type { Express } from "express";

describe("Express app integration", () => {
  let app: Express;

  beforeAll(async () => {
    // The health and root routes do not query the database; this satisfies
    // the database module's import-time configuration requirement.
    process.env.DATABASE_URL ??=
      "postgres://integration-test:integration-test@127.0.0.1:5432/integration_test";
    ({ default: app } = await import("../../../src/app"));
  });

  it("serves the health route through the configured middleware and router", async () => {
    const response = await request(app).get("/api/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      message: "Backend health endpoint is working",
    });
  });

  it("serves the root status route", async () => {
    const response = await request(app).get("/");

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      message: "Backend is working",
    });
  });
});
