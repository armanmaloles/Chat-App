import {
  assertRedisPipelineSucceeded,
  redisClient,
} from "../config/redis";

const ONLINE_TTL_SECONDS = 45;
const SOCKET_TTL_SECONDS = 60;
const LAST_SEEN_TTL_SECONDS = 30 * 24 * 60 * 60;
const localHeartbeats = new Map<
  string,
  { updatedAt: number; timeout: NodeJS.Timeout }
>();
const localSockets = new Map<string, Map<string, NodeJS.Timeout>>();

const keys = {
  online: (userId: string) => `user:online:${userId}`,
  heartbeat: (userId: string) => `user:heartbeat:${userId}`,
  sockets: (userId: string) => `user:sockets:${userId}`,
  lastSeen: (userId: string) => `user:lastSeen:${userId}`,
};

const logPresenceError = (operation: string, error: unknown) => {
  const message = error instanceof Error ? error.message : "unknown error";
  const safeMessage = message.replace(
    /(rediss?:\/\/)[^@\s]+@/gi,
    "$1[redacted]@",
  );
  console.error(`[Redis] Presence ${operation} failed: ${safeMessage}`);
};

const setLocalHeartbeat = (userId: string, updatedAt: number) => {
  const previous = localHeartbeats.get(userId);
  if (previous) clearTimeout(previous.timeout);
  const timeout = setTimeout(
    () => localHeartbeats.delete(userId),
    ONLINE_TTL_SECONDS * 1000,
  );
  timeout.unref();
  localHeartbeats.set(userId, { updatedAt, timeout });
};

const addLocalSocket = (userId: string, socketId: string) => {
  const sockets = localSockets.get(userId) ?? new Map<string, NodeJS.Timeout>();
  const previous = sockets.get(socketId);
  if (previous) clearTimeout(previous);
  const timeout = setTimeout(
    () => removeLocalSocket(userId, socketId),
    SOCKET_TTL_SECONDS * 1000,
  );
  timeout.unref();
  sockets.set(socketId, timeout);
  localSockets.set(userId, sockets);
};

const removeLocalSocket = (userId: string, socketId: string) => {
  const sockets = localSockets.get(userId);
  const timeout = sockets?.get(socketId);
  if (timeout) clearTimeout(timeout);
  sockets?.delete(socketId);
  if (sockets?.size === 0) localSockets.delete(userId);
};

export const recordHeartbeat = async (userId: string) => {
  const now = Date.now();
  setLocalHeartbeat(userId, now);
  if (!redisClient || redisClient.status !== "ready") return;

  try {
    const pipeline = redisClient.pipeline();
    pipeline.set(keys.heartbeat(userId), String(now), "EX", ONLINE_TTL_SECONDS);
    pipeline.set(keys.online(userId), String(now), "EX", ONLINE_TTL_SECONDS);
    pipeline.set(keys.lastSeen(userId), new Date(now).toISOString(), "EX", LAST_SEEN_TTL_SECONDS);
    assertRedisPipelineSucceeded(await pipeline.exec());
  } catch (error) {
    logPresenceError("heartbeat", error);
  }
};

export const clearHeartbeat = async (userId: string) => {
  const heartbeat = localHeartbeats.get(userId);
  if (heartbeat) clearTimeout(heartbeat.timeout);
  localHeartbeats.delete(userId);
  if (!redisClient || redisClient.status !== "ready") return;

  try {
    const socketCount = await redisClient.scard(keys.sockets(userId));
    await redisClient.del(keys.heartbeat(userId));
    if (socketCount === 0) await redisClient.del(keys.online(userId));
  } catch (error) {
    logPresenceError("clear heartbeat", error);
  }
};

export const isUserActive = async (userId: string) => {
  if (redisClient?.status === "ready") {
    try {
      const [online, socketCount] = await Promise.all([
        redisClient.exists(keys.online(userId)),
        redisClient.scard(keys.sockets(userId)),
      ]);
      return online > 0 || socketCount > 0;
    } catch (error) {
      logPresenceError("lookup", error);
    }
  }

  const heartbeat = localHeartbeats.get(userId);
  if (
    heartbeat !== undefined &&
    Date.now() - heartbeat.updatedAt < ONLINE_TTL_SECONDS * 1000
  ) {
    return true;
  }
  if (heartbeat !== undefined) {
    clearTimeout(heartbeat.timeout);
    localHeartbeats.delete(userId);
  }
  return (localSockets.get(userId)?.size ?? 0) > 0;
};

export const addUserSocket = async (userId: string, socketId: string) => {
  addLocalSocket(userId, socketId);

  if (!redisClient || redisClient.status !== "ready") return;
  try {
    const pipeline = redisClient.pipeline();
    pipeline.sadd(keys.sockets(userId), socketId);
    pipeline.expire(keys.sockets(userId), SOCKET_TTL_SECONDS);
    pipeline.set(keys.online(userId), String(Date.now()), "EX", ONLINE_TTL_SECONDS);
    assertRedisPipelineSucceeded(await pipeline.exec());
  } catch (error) {
    logPresenceError("socket connect", error);
  }
};

export const removeUserSocket = async (userId: string, socketId: string) => {
  removeLocalSocket(userId, socketId);

  if (!redisClient || redisClient.status !== "ready") return;
  try {
    await redisClient.srem(keys.sockets(userId), socketId);
    const [socketCount, heartbeat] = await Promise.all([
      redisClient.scard(keys.sockets(userId)),
      redisClient.exists(keys.heartbeat(userId)),
    ]);
    if (socketCount === 0) {
      await redisClient.del(keys.sockets(userId));
      if (heartbeat === 0) {
        const results = await redisClient
          .multi()
          .del(keys.online(userId))
          .set(
            keys.lastSeen(userId),
            new Date().toISOString(),
            "EX",
            LAST_SEEN_TTL_SECONDS,
          )
          .exec();
        assertRedisPipelineSucceeded(results);
      }
    }
  } catch (error) {
    logPresenceError("socket disconnect", error);
  }
};

export const getLastSeen = async (userId: string) => {
  if (redisClient?.status === "ready") {
    try {
      return await redisClient.get(keys.lastSeen(userId));
    } catch (error) {
      logPresenceError("last seen lookup", error);
    }
  }
  const timestamp = localHeartbeats.get(userId)?.updatedAt;
  return timestamp ? new Date(timestamp).toISOString() : null;
};

export const presenceTtlSeconds = ONLINE_TTL_SECONDS;
