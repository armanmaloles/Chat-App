import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { validate } from "../../src/middleware/validate";

const paramsSchema = z.object({ id: z.string().uuid() }).strict();
const bodySchema = z.object({ value: z.string() }).strict();
const querySchema = z.object({ tag: z.literal("blue").optional() }).strict();

const createApp = () => {
  const app = express();
  app.use(express.json());
  app.post(
    "/items/:id",
    validate({ body: bodySchema, params: paramsSchema, query: querySchema }),
    (req, res) => res.status(200).json({ ...req.params, ...req.body, ...req.query }),
  );
  return app;
};

describe("request validation middleware", () => {
  it("validates body, params, and query independently", async () => {
    const response = await request(createApp())
      .post("/items/123e4567-e89b-42d3-a456-426614174000?tag=blue")
      .send({ value: "ok" });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: "123e4567-e89b-42d3-a456-426614174000",
      value: "ok",
      tag: "blue",
    });
  });

  it("returns structured 400 errors for every invalid request source", async () => {
    const response = await request(createApp())
      .post("/items/not-a-uuid?tag=12")
      .send({ value: 12 });

    expect(response.status).toBe(400);
    expect(response.body.error).toBe("Validation failed");
    expect(response.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "body.value", code: expect.any(String) }),
        expect.objectContaining({ path: "params.id", code: expect.any(String) }),
        expect.objectContaining({ path: "query.tag", code: expect.any(String) }),
      ]),
    );
  });
});
