import http from "http";
import app from "./app";
import { ENV } from "./config/env";
import { closeRedis, connectRedis } from "./config/redis";
import { closeDatabasePool } from "./db";
import { closeSocket, initSocket } from "./socket";

export const server = http.createServer(app);

const port = ENV.PORT ? Number(ENV.PORT) : 3001;
let shuttingDown = false;

export const startServer = async () => {
  await connectRedis();
  initSocket(server);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, () => {
      server.removeListener("error", reject);
      console.log(`Server is up and running on PORT: ${port}`);
      resolve();
    });
  });
};

export const shutdownServer = async (signal: string) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.info(`Received ${signal}; shutting down`);

  try {
    await closeSocket();
  } catch (error) {
    console.error("Failed to close Socket.IO:", error);
    process.exitCode = 1;
  }

  if (server.listening) {
    try {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    } catch (error) {
      console.error("Failed to close HTTP server:", error);
      process.exitCode = 1;
    }
  }

  const cleanupResults = await Promise.allSettled([
    closeRedis(),
    closeDatabasePool(),
  ]);
  cleanupResults.forEach((result) => {
    if (result.status === "rejected") {
      console.error("Failed to close application connection:", result.reason);
      process.exitCode = 1;
    }
  });
};

if (process.env.NODE_ENV !== "test") {
  process.once("SIGINT", () => void shutdownServer("SIGINT"));
  process.once("SIGTERM", () => void shutdownServer("SIGTERM"));
  void startServer().catch((error: unknown) => {
    console.error("Server startup failed:", error);
    process.exitCode = 1;
    void shutdownServer("startup failure");
  });
}
