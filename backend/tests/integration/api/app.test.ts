import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import type { Express } from "express";
import { loadApp } from "./fixtures";

describe("Express app integration", () => {
  let app: Express;

  beforeAll(async () => {
    app = await loadApp();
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
