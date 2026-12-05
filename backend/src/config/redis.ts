import Redis from "ioredis";
import { ENV } from "./env";

const RETRY_LIMIT = 5;

const createRedisClient = (url: string) =>
  new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    retryStrategy: (attempt) =>
      attempt > RETRY_LIMIT ? null : Math.min(attempt * 250, 1500),
  });

export const redisClient = ENV.REDIS_URL
  ? createRedisClient(ENV.REDIS_URL)
  : null;
export const redisPublisher = redisClient?.duplicate() ?? null;
export const redisSubscriber = redisClient?.duplicate() ?? null;

export const assertRedisPipelineSucceeded = (
  results: Array<[Error | null, unknown]> | null,
) => {
  const commandError = results?.find(([error]) => error)?.[0];
  if (commandError) throw commandError;
};

const logRedisError = (error: Error) => {
  const safeMessage = error.message.replace(
    /(rediss?:\/\/)[^@\s]+@/gi,
    "$1[redacted]@",
  );
  console.error("[Redis] Connection error:", safeMessage);
};

for (const client of [redisClient, redisPublisher, redisSubscriber]) {
  client?.on("error", logRedisError);
  client?.on("reconnecting", () => console.warn("[Redis] Reconnecting"));
}

export const connectRedis = async () => {
  if (!redisClient || !redisPublisher || !redisSubscriber) return false;

  const clients = [redisClient, redisPublisher, redisSubscriber];
  const results = await Promise.all(
    clients.map(async (client) => {
      try {
        await client.connect();
        return true;
      } catch {
        return false;
      }
    }),
  );

  if (results.some((connected) => !connected)) {
    console.warn(
      "[Redis] Startup connection failed; cache, presence, and distributed rate limits will use local fallbacks",
    );
    return false;
  }

  console.info("[Redis] Connected");
  return true;
};

export const closeRedis = async () => {
  const clients = [redisClient, redisPublisher, redisSubscriber].filter(
    (client): client is Redis => client !== null,
  );

  await Promise.all(
    clients.map(async (client) => {
      if (client.status === "ready") {
        await client.quit();
      } else {
        client.disconnect();
      }
    }),
  );
};
