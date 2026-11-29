import type { NextFunction, Request, Response } from "express";
import { z } from "zod";

type RequestSchemas = {
  body?: z.ZodType;
  params?: z.ZodType;
  query?: z.ZodType;
};

export const validate = (schemas: RequestSchemas) =>
  (req: Request, res: Response, next: NextFunction) => {
    const errors: Array<{ path: string; message: string; code: string }> = [];

    for (const source of ["body", "params", "query"] as const) {
      const schema = schemas[source];
      if (!schema) continue;

      const result = schema.safeParse(req[source]);
      if (!result.success) {
        for (const issue of result.error.issues) {
          if (issue.code === "unrecognized_keys") {
            errors.push(
              ...issue.keys.map((key) => ({
                path: [source, ...issue.path, key].join("."),
                message: issue.message,
                code: issue.code,
              })),
            );
          } else {
            errors.push({
              path: [source, ...issue.path].join("."),
              message: issue.message,
              code: issue.code,
            });
          }
        }
        continue;
      }

      if (source === "query") {
        Object.defineProperty(req, "query", {
          value: result.data,
          writable: true,
          configurable: true,
        });
      } else {
        Object.assign(req, { [source]: result.data });
      }
    }

    if (errors.length > 0) {
      return res.status(400).json({
        error: "Validation failed",
        details: errors,
      });
    }

    return next();
  };
