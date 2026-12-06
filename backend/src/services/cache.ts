import { redisClient } from "../config/redis";
import { getConversationMembers, getUserConversations } from "../db/queries";

const logCacheError = (operation: string, error: unknown) => {
  const message = error instanceof Error ? error.message : "unknown error";
  const safeMessage = message.replace(
    /(rediss?:\/\/)[^@\s]+@/gi,
    "$1[redacted]@",
  );
  console.error(`[Redis] Cache ${operation} failed: ${safeMessage}`);
};

export const getCachedOrLoad = async <T>(
  key: string,
  ttlSeconds: number,
  load: () => Promise<T>,
): Promise<T> => {
  if (redisClient?.status === "ready") {
    try {
      const cached = await redisClient.get(key);
      if (cached !== null) {
        try {
          return JSON.parse(cached) as T;
        } catch (error) {
          logCacheError("deserialize", error);
          await redisClient.del(key);
        }
      }
    } catch (error) {
      logCacheError("read", error);
    }
  }

  const value = await load();
  if (value !== undefined && redisClient?.status === "ready") {
    try {
      await redisClient.set(key, JSON.stringify(value), "EX", ttlSeconds);
    } catch (error) {
      logCacheError("write", error);
    }
  }
  return value;
};

export const invalidateCacheKeys = async (...keys: string[]) => {
  if (redisClient?.status !== "ready" || keys.length === 0) return;
  try {
    await redisClient.del(...keys);
  } catch (error) {
    logCacheError("invalidation", error);
  }
};

export const invalidateConversationCaches = async (
  conversationId: string,
  userIds: string[] = [],
) => {
  await invalidateCacheKeys(
    cacheKeys.conversation(conversationId),
    cacheKeys.messages(conversationId),
    ...userIds.map(cacheKeys.conversations),
  );
};

export const invalidateUserConversationCaches = async (userId: string) => {
  try {
    const memberships = await getUserConversations(userId);
    await Promise.all(
      memberships.map(async ({ conversation }) => {
        const conversationId = conversation?.id;
        if (!conversationId) return;
        const members = await getConversationMembers(conversationId);
        await invalidateConversationCaches(
          conversationId,
          members.map((member) => member.userId),
        );
      }),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    console.error(`[Cache] User conversation invalidation failed: ${message}`);
  }
};

export const cacheKeys = {
  conversations: (userId: string) => `conversations:${userId}`,
  conversation: (conversationId: string) =>
    `conversation:${conversationId}`,
  messages: (conversationId: string) =>
    `messages:${conversationId}:recent:20`,
};
