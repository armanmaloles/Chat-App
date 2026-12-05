import type { Request, Response } from "express";
import { createUser, getAllUsers, getUserById, updateUser, upsertUser, deleteUser } from "../db/queries";
import {
  clearHeartbeat,
  isUserActive,
  recordHeartbeat,
} from "../services/presence";
import { invalidateUserConversationCaches } from "../services/cache";
import type {
  CreateUserInput,
  UpdateUserInput,
  UpsertUserInput,
} from "../schemas/users.schema";

type ClerkRequest = Request & {
  auth?: {
    userId?: string | null;
  };
};

export { isUserActive };

export const createUserHandler = async (req: Request, res: Response) => {
  try {
    const body = req.body as CreateUserInput;
    const authenticatedUserId = (req as ClerkRequest).auth?.userId;
    if (authenticatedUserId && body.id !== authenticatedUserId) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const user = await createUser(body);
    res.status(201).json(user);
  } catch (error) {
    console.error("Create user error:", error);
    res.status(500).json({ error: "Failed to create user" });
  }
};

export const upsertUserHandler = async (req: Request, res: Response) => {
  const { id, email, name } = req.body ?? {};
  if (
    typeof id !== "string" ||
    typeof email !== "string" ||
    typeof name !== "string"
  ) {
    return res.status(400).json({ error: "User ID, email, and name are required" });
  }

  const body = req.body as UpsertUserInput;
  const authenticatedUserId = (req as ClerkRequest).auth?.userId;
  if (authenticatedUserId && body.id !== authenticatedUserId) {
    return res.status(403).json({ error: "Forbidden" });
  }

  try {
    const user = await upsertUser(body);
    await invalidateUserConversationCaches(body.id);
    res.status(200).json(user);
  } catch (error) {
    console.error("Upsert user error:", error);
    res.status(500).json({ error: "Failed to save user" });
  }
};

export const getUsersHandler = async (_req: Request, res: Response) => {
  try {
    const users = await getAllUsers();
    const usersWithActive = await Promise.all(
      users.map(async (user) => ({
        ...user,
        isActive:
          user.activeStatusEnabled !== false && (await isUserActive(user.id)),
      })),
    );
    return res.status(200).json(usersWithActive);
  } catch (error) {
    console.error("Get users error:", error);
    return res.status(500).json({ error: "Failed to fetch users" });
  }
};

export const setActiveHandler = async (req: Request, res: Response) => {
  try {
    const authUserId = (req as ClerkRequest).auth?.userId;
    if (!authUserId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    await recordHeartbeat(authUserId);

    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("Set active status error:", error);
    return res.status(500).json({ error: "Failed to update active status" });
  }
};

export const clearActiveHandler = async (req: Request, res: Response) => {
  try {
    const authUserId = (req as ClerkRequest).auth?.userId;
    if (!authUserId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    await clearHeartbeat(authUserId);

    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error("Clear active status error:", error);
    return res.status(500).json({ error: "Failed to clear active status" });
  }
};

export const getUserHandler = async (req: Request, res: Response) => {
  try {
    const userId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const user = await getUserById(userId);

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    return res.status(200).json(user);
  } catch (error) {
    console.error("Get user error:", error);
    return res.status(500).json({ error: "Failed to fetch user" });
  }
};

export const updateUserHandler = async (req: Request, res: Response) => {
  try {
    const userId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const user = await updateUser(userId, req.body as UpdateUserInput);

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    await invalidateUserConversationCaches(userId);
    return res.status(200).json(user);
  } catch (error) {
    console.error("Update user error:", error);
    return res.status(500).json({ error: "Failed to update user" });
  }
};

export const deleteUserHandler = async (req: Request, res: Response) => {
  try {
    const userId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const authUserId = (req as any).auth?.userId;

    if (!authUserId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    if (authUserId !== userId) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const user = await deleteUser(userId);

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    await invalidateUserConversationCaches(userId);
    return res.status(200).json({ message: "User account deleted" });
  } catch (error) {
    console.error("Delete user error:", error);
    return res.status(500).json({ error: "Failed to delete user" });
  }
};
