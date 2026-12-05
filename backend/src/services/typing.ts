import {
  assertRedisPipelineSucceeded,
  redisClient,
} from "../config/redis";

export type TypingUser = {
  userId: string;
  userName: string;
};

type TypingStatus = TypingUser & {
  conversationId: string;
  updatedAt: number;
  timeout: NodeJS.Timeout;
};

const TYPING_TTL_SECONDS = 5;
const localStatuses = new Map<string, TypingStatus>();

const typingKey = (conversationId: string, userId: string) =>
  `typing:${conversationId}:${userId}`;
const typingUsersKey = (conversationId: string) =>
  `typing:${conversationId}:users`;

const logTypingError = (operation: string, error: unknown) => {
  const message = error instanceof Error ? error.message : "unknown error";
  const safeMessage = message.replace(
    /(rediss?:\/\/)[^@\s]+@/gi,
    "$1[redacted]@",
  );
  console.error(`[Redis] Typing ${operation} failed: ${safeMessage}`);
};

export const setTypingUser = async (
  conversationId: string,
  user: TypingUser,
  isTyping: boolean,
) => {
  const key = `${conversationId}:${user.userId}`;
  if (isTyping) {
    const updatedAt = Date.now();
    const previous = localStatuses.get(key);
    if (previous) clearTimeout(previous.timeout);
    const timeout = setTimeout(() => {
      if (localStatuses.get(key)?.updatedAt === updatedAt) {
        localStatuses.delete(key);
      }
    }, TYPING_TTL_SECONDS * 1000);
    timeout.unref();
    localStatuses.set(key, {
      ...user,
      conversationId,
      updatedAt,
      timeout,
    });
  } else {
    const previous = localStatuses.get(key);
    if (previous) clearTimeout(previous.timeout);
    localStatuses.delete(key);
  }

  if (!redisClient || redisClient.status !== "ready") return;
  try {
    if (isTyping) {
      const pipeline = redisClient.pipeline();
      pipeline.set(
        typingKey(conversationId, user.userId),
        JSON.stringify(user),
        "EX",
        TYPING_TTL_SECONDS,
      );
      pipeline.sadd(typingUsersKey(conversationId), user.userId);
      pipeline.expire(typingUsersKey(conversationId), TYPING_TTL_SECONDS * 2);
      assertRedisPipelineSucceeded(await pipeline.exec());
    } else {
      const results = await redisClient
        .multi()
        .del(typingKey(conversationId, user.userId))
        .srem(typingUsersKey(conversationId), user.userId)
        .exec();
      assertRedisPipelineSucceeded(results);
    }
  } catch (error) {
    logTypingError("update", error);
  }
};

export const getTypingUsers = async (conversationId: string) => {
  if (redisClient?.status === "ready") {
    try {
      const userIds = await redisClient.smembers(typingUsersKey(conversationId));
      if (userIds.length === 0) return [];

      const values = await redisClient.mget(
        ...userIds.map((userId) => typingKey(conversationId, userId)),
      );
      const activeUsers: TypingUser[] = [];
      const expiredUserIds: string[] = [];
      values.forEach((value, index) => {
        if (value === null) {
          expiredUserIds.push(userIds[index]);
          return;
        }
        try {
          activeUsers.push(JSON.parse(value) as TypingUser);
        } catch (error) {
          logTypingError("deserialize", error);
          expiredUserIds.push(userIds[index]);
        }
      });
      if (expiredUserIds.length > 0) {
        await redisClient.srem(typingUsersKey(conversationId), ...expiredUserIds);
      }
      return activeUsers;
    } catch (error) {
      logTypingError("lookup", error);
    }
  }

  const now = Date.now();
  const activeUsers: TypingUser[] = [];
  for (const [key, status] of localStatuses) {
    if (status.conversationId !== conversationId) continue;
    if (now - status.updatedAt >= TYPING_TTL_SECONDS * 1000) {
      clearTimeout(status.timeout);
      localStatuses.delete(key);
    } else {
      activeUsers.push({ userId: status.userId, userName: status.userName });
    }
  }
  return activeUsers;
};
