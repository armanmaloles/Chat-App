import express from "express";
import { clerkMiddleware } from "@clerk/express";
import cors from "cors";
import { ENV } from "./config/env";
import healthRoutes from "./routes/healthRoutes";
import usersRoutes from "./routes/usersRoutes";
import conversationsRoutes from "./routes/conversationsRoutes";
import conversationMembersRoutes from "./routes/conversationMembersRoutes";
import messagesRoutes from "./routes/messagesRoutes";
import typingRoutes from "./routes/typingRoutes";
import { messageRequestRateLimit } from "./middleware/rateLimit";

export const app = express();

export const errorHandler = (
  err: unknown,
  _req: express.Request,
  res: express.Response,
  next: express.NextFunction,
) => {
  if (
    typeof err === "object" &&
    err !== null &&
    "status" in err &&
    err.status === 401
  ) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  return next(err);
};

app.use(cors({ origin: ENV.FRONTEND_URL }));
app.use(clerkMiddleware());
app.use("/api/conversations/:conversationId/messages", messageRequestRateLimit);
app.use(express.json({ limit: "75mb" }));
app.use(express.urlencoded({ extended: true, limit: "75mb" }));

app.use("/api", healthRoutes);
app.use("/api", usersRoutes);
app.use("/api", conversationsRoutes);
app.use("/api", conversationMembersRoutes);
app.use("/api", messagesRoutes);
app.use("/api", typingRoutes);

app.get("/", (_req, res) => {
  res.json({
    message: "Backend is working",
    port: ENV.PORT,
  });
});

app.use(errorHandler);

export default app;
