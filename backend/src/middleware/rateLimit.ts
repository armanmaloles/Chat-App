import type { NextFunction, Request, Response } from "express";
import {
  RateLimiterMemory,
  RateLimiterRedis,
  RateLimiterRes,
} from "rate-limiter-flexible";
import { redisClient } from "../config/redis";

type LimitOptions = {
  points: number;
  duration: number;
  keyPrefix: string;
  message: string;
};

const logLimiterError = (error: unknown) => {
  const message =
    error instanceof Error ? error.message : "unknown limiter error";
  const safeMessage = message.replace(
    /(rediss?:\/\/)[^@\s]+@/gi,
    "$1[redacted]@",
  );
  console.error("[RateLimit] Limiter error:", safeMessage);
};

const memoryLimiters = new Map<string, RateLimiterMemory>();
const getMemoryLimiter = (options: LimitOptions) => {
  let limiter = memoryLimiters.get(options.keyPrefix);
  if (!limiter) {
    limiter = new RateLimiterMemory({
      keyPrefix: options.keyPrefix,
      points: options.points,
      duration: options.duration,
    });
    memoryLimiters.set(options.keyPrefix, limiter);
  }
  return limiter;
};

const getRateLimiter = (options: LimitOptions) => {
  const fallback = getMemoryLimiter(options);
  if (!redisClient) return fallback;
  return new RateLimiterRedis({
    storeClient: redisClient,
    keyPrefix: options.keyPrefix,
    points: options.points,
    duration: options.duration,
    insuranceLimiter: fallback,
    rejectIfRedisNotReady: true,
  });
};

const getClientKey = (req: Request) => {
  const auth = (req as Request & { auth?: { userId?: string | null } }).auth;
  return auth?.userId || req.ip || req.socket.remoteAddress || "unknown";
};

export const createRateLimit = (options: LimitOptions) => {
  const limiter = getRateLimiter(options);
  return (req: Request, res: Response, next: NextFunction) => {
    void limiter
      .consume(getClientKey(req))
      .then(() => next())
      .catch((error: unknown) => {
        if (error instanceof RateLimiterRes) {
          res.status(429).json({ error: options.message });
          return;
        }
        logLimiterError(error);
        void getMemoryLimiter(options)
          .consume(getClientKey(req))
          .then(() => next())
          .catch((fallbackError: unknown) => {
            if (fallbackError instanceof RateLimiterRes) {
              res.status(429).json({ error: options.message });
              return;
            }
            logLimiterError(fallbackError);
            next();
          });
      });
  };
};

export const messageRateLimit = createRateLimit({
  points: 90,
  duration: 60,
  keyPrefix: "rate:messages",
  message: "Too many messages. Please slow down and try again.",
});

export const uploadRateLimit = createRateLimit({
  points: 10,
  duration: 600,
  keyPrefix: "rate:uploads",
  message: "Too many file uploads. Please wait before uploading again.",
});

export const typingRateLimit = createRateLimit({
  points: 120,
  duration: 60,
  keyPrefix: "rate:typing",
  message: "Too many typing updates. Please slow down and try again.",
});

export const heartbeatRateLimit = createRateLimit({
  points: 20,
  duration: 60,
  keyPrefix: "rate:heartbeat",
  message: "Too many activity updates. Please try again shortly.",
});

export const conversationCreateRateLimit = createRateLimit({
  points: 10,
  duration: 60,
  keyPrefix: "rate:conversation-create",
  message: "Too many conversations created. Please try again shortly.",
});

export const messageRequestRateLimit = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (req.method !== "POST") {
    next();
    return;
  }
  return messageRateLimit(req, res, next);
};

export const uploadBodyRateLimit = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const body = req.body as
    | { attachment?: unknown; attachments?: unknown }
    | undefined;
  const hasAttachment =
    Boolean(body?.attachment) ||
    (Array.isArray(body?.attachments) && body.attachments.length > 0);
  if (!hasAttachment) {
    next();
    return;
  }
  return uploadRateLimit(req, res, next);
};
