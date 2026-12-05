import type { Request, Response } from "express";
import {
  createConversation,
  getConversationById,
  getUserConversations,
  isUserConversationMember,
} from "../db/queries";
import { isUserActive } from "./usersController";
import type { CreateConversationInput } from "../schemas/conversations.schema";
import { cacheKeys, getCachedOrLoad } from "../services/cache";

type ClerkRequest = Request & {
  auth?: {
    userId?: string | null;
  };
};

export const createConversationHandler = async (req: Request, res: Response) => {
  try {
    const body = req.body as CreateConversationInput;
    const authenticatedUserId = (req as ClerkRequest).auth?.userId;
    if (authenticatedUserId && body.createdBy !== authenticatedUserId) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const conversation = await createConversation(body);
    res.status(201).json(conversation);
  } catch (error) {
    console.error("Create conversation error:", error);
    res.status(500).json({ error: "Failed to create conversation" });
  }
};

export const getConversationHandler = async (req: Request, res: Response) => {
  try {
    const conversationId = Array.isArray(req.params.conversationId)
      ? req.params.conversationId[0]
      : req.params.conversationId;
    const userId = (req as ClerkRequest).auth?.userId;
    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    if (!(await isUserConversationMember(conversationId, userId))) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const conversation = await getCachedOrLoad(
      cacheKeys.conversation(conversationId),
      300,
      () => getConversationById(conversationId),
    );

    if (!conversation) {
      return res.status(404).json({ error: "Conversation not found" });
    }

    return res.status(200).json(conversation);
  } catch (error) {
    console.error("Get conversation error:", error);
    return res.status(500).json({ error: "Failed to fetch conversation" });
  }
};

export const getUserConversationsHandler = async (req: Request, res: Response) => {
  try {
    const userId = Array.isArray(req.params.userId) ? req.params.userId[0] : req.params.userId;
    const authenticatedUserId = (req as ClerkRequest).auth?.userId;
    if (!authenticatedUserId) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    if (authenticatedUserId !== userId) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const conversations = await getCachedOrLoad(
      cacheKeys.conversations(userId),
      300,
      () => getUserConversations(userId),
    );
    const conversationsWithOnline = await Promise.all(
      conversations.map(async (row) => {
        const members = row.conversation.members;
        const membersWithOnline = members
          ? await Promise.all(
              members.map(async (member) => {
                if (!member.user) return { ...member, user: member.user };
                const active =
                  member.user.activeStatusEnabled !== false &&
                  (await isUserActive(member.user.id));
                return {
                  ...member,
                  user: { ...member.user, isOnline: active, isActive: active },
                };
              }),
            )
          : undefined;

        return {
          ...row,
          conversation: {
            ...row.conversation,
            members: membersWithOnline,
          },
        };
      }),
    );
    return res.status(200).json(conversationsWithOnline);
  } catch (error) {
    console.error("Get user conversations error:", error);
    return res.status(500).json({ error: "Failed to fetch conversations" });
  }
};
