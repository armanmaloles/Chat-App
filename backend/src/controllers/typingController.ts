import type { Request, Response } from "express";
import { getUserById, isUserConversationMember } from "../db/queries";
import { getIoIfInitialized } from "../socket";
import type { SetTypingInput } from "../schemas/typing.schema";
import { getTypingUsers, setTypingUser } from "../services/typing";

type ClerkRequest = Request & {
  auth?: {
    userId?: string | null;
  };
};

const getConversationId = (req: Request) =>
  Array.isArray(req.params.conversationId)
    ? req.params.conversationId[0]
    : req.params.conversationId;

const broadcastTypingUsers = async (conversationId: string) => {
  const io = getIoIfInitialized();
  if (!io) return;

  const typingUsers = await getTypingUsers(conversationId);
  io.to(conversationId).emit("typing.updated", typingUsers);
};

export const setTypingStatusHandler = async (req: Request, res: Response) => {
  try {
    const conversationId = getConversationId(req);
    const authUserId = (req as ClerkRequest).auth?.userId;
    if (!conversationId || !authUserId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const body = req.body as SetTypingInput;
    if (body.userId && body.userId !== authUserId) {
      return res.status(403).json({ error: "Forbidden" });
    }
    if (!(await isUserConversationMember(conversationId, authUserId))) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const user = await getUserById(authUserId);
    await setTypingUser(
      conversationId,
      {
        userId: authUserId,
        userName: user?.name || user?.email || "Unknown",
      },
      body.isTyping,
    );

    try {
      await broadcastTypingUsers(conversationId);
    } catch (error) {
      console.error("Failed to broadcast typing status:", error);
    }

    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("Set typing status error:", error);
    return res.status(500).json({ error: "Failed to update typing status" });
  }
};

export const getTypingStatusHandler = async (req: Request, res: Response) => {
  try {
    const conversationId = getConversationId(req);
    const authUserId = (req as ClerkRequest).auth?.userId;
    if (!conversationId || !authUserId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    if (!(await isUserConversationMember(conversationId, authUserId))) {
      return res.status(403).json({ error: "Forbidden" });
    }

    return res.status(200).json(await getTypingUsers(conversationId));
  } catch (error) {
    console.error("Get typing status error:", error);
    return res.status(500).json({ error: "Failed to fetch typing status" });
  }
};
