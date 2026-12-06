import type { Server as HttpServer } from "http";
import { verifyToken } from "@clerk/backend";
import { createAdapter } from "@socket.io/redis-adapter";
import { Server as IOServer } from "socket.io";
import { ENV } from "./config/env";
import { redisPublisher, redisSubscriber } from "./config/redis";
import {
  getUserById,
  isUserConversationMember,
} from "./db/queries";
import {
  addUserSocket,
  removeUserSocket,
} from "./services/presence";
import { getTypingUsers, setTypingUser } from "./services/typing";

type TypingPayload = {
  conversationId?: unknown;
  isTyping?: unknown;
};

let io: IOServer | null = null;

const broadcastTypingUsers = async (conversationId: string) => {
  const typingUsers = await getTypingUsers(conversationId);
  getIo().to(conversationId).emit("typing.updated", typingUsers);
};

export function initSocket(server: HttpServer) {
  io = new IOServer(server, {
    cors: {
      origin: ENV.FRONTEND_URL,
      methods: ["GET", "POST"],
      credentials: true,
    },
  });

  if (
    redisPublisher?.status === "ready" &&
    redisSubscriber?.status === "ready"
  ) {
    io.adapter(createAdapter(redisPublisher, redisSubscriber));
  } else if (ENV.REDIS_URL) {
    console.warn(
      "[Socket.IO] Redis adapter unavailable; events will only reach this server instance",
    );
  }

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (typeof token !== "string" || !token || !ENV.CLERK_SECRET_KEY) {
      next(new Error("Unauthorized"));
      return;
    }

    void verifyToken(token, { secretKey: ENV.CLERK_SECRET_KEY })
      .then((claims) => {
        if (typeof claims.sub !== "string" || !claims.sub) {
          next(new Error("Unauthorized"));
          return;
        }
        socket.data.userId = claims.sub;
        next();
      })
      .catch(() => next(new Error("Unauthorized")));
  });

  io.on("connection", (socket) => {
    const userId = socket.data.userId as string;
    void addUserSocket(userId, socket.id);
    const presenceHeartbeat = setInterval(
      () => void addUserSocket(userId, socket.id),
      20_000,
    );
    presenceHeartbeat.unref();

    socket.on("join", (room: unknown) => {
      if (typeof room !== "string") return;
      void isUserConversationMember(room, userId)
        .then((isMember) => {
          if (isMember && socket.connected) socket.join(room);
        })
        .catch((error: unknown) => {
          console.error("[Socket.IO] Failed to authorize room join:", error);
        });
    });

    socket.on("leave", (room: unknown) => {
      if (typeof room === "string") socket.leave(room);
    });

    socket.on("typing", (payload: TypingPayload) => {
      const conversationId = payload?.conversationId;
      if (typeof conversationId !== "string") return;
      void (async () => {
        if (!(await isUserConversationMember(conversationId, userId))) return;
        const user = await getUserById(userId);
        await setTypingUser(
          conversationId,
          {
            userId,
            userName: user?.name || user?.email || "Unknown",
          },
          payload.isTyping === true,
        );
        await broadcastTypingUsers(conversationId);
      })().catch((error: unknown) => {
        console.error("[Socket.IO] Failed to update typing status:", error);
      });
    });

    socket.on("disconnect", () => {
      clearInterval(presenceHeartbeat);
      void removeUserSocket(userId, socket.id);
    });
  });

  return io;
}

export const closeSocket = async () => {
  if (!io) return;
  const socketServer = io;
  io = null;
  await new Promise<void>((resolve) => socketServer.close(() => resolve()));
};

export function getIo() {
  if (!io) throw new Error("Socket.IO not initialized");
  return io;
}

export function getIoIfInitialized() {
  return io;
}
