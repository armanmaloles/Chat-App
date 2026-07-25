import type { Server as HttpServer } from "http";
import { Server as IOServer } from "socket.io";
import { ENV } from "./config/env";

let io: IOServer | null = null;

export function initSocket(server: HttpServer) {
  io = new IOServer(server, {
    cors: {
      origin: ENV.FRONTEND_URL,
      methods: ["GET", "POST"],
      credentials: true,
    },
  });

  io.on("connection", (socket) => {
    socket.on("join", (room: string) => {
      if (typeof room === "string") socket.join(room);
    });

    socket.on("leave", (room: string) => {
      if (typeof room === "string") socket.leave(room);
    });

    socket.on("typing", (payload: any) => {
      if (!io) return;
      const { conversationId } = payload || {};
      if (conversationId) {
        io.to(conversationId).emit("typing.updated", payload);
      }
    });
  });

  return io;
}

export function getIo() {
  if (!io) throw new Error("Socket.IO not initialized");
  return io;
}
