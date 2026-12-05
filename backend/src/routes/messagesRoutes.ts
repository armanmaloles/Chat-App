import express from "express";
import { requireAuth } from "@clerk/express";
import {
  createMessageHandler,
  deleteMessageHandler,
  getConversationMessagesHandler,
  getMessageHandler,
} from "../controllers/messagesController";
import { validate } from "../middleware/validate";
import {
  conversationMessagesParamsSchema,
  conversationMessagesQuerySchema,
  createMessageSchema,
  messageIdParamsSchema,
} from "../schemas/messages.schema";
import { uploadBodyRateLimit } from "../middleware/rateLimit";

const router = express.Router();

router.use(requireAuth());

router.post(
  "/conversations/:conversationId/messages",
  uploadBodyRateLimit,
  validate({ params: conversationMessagesParamsSchema, body: createMessageSchema }),
  createMessageHandler,
);
router.get("/messages/:messageId", validate({ params: messageIdParamsSchema }), getMessageHandler);
router.get(
  "/conversations/:conversationId/messages",
  validate({
    params: conversationMessagesParamsSchema,
    query: conversationMessagesQuerySchema,
  }),
  getConversationMessagesHandler,
);
router.delete("/messages/:messageId", validate({ params: messageIdParamsSchema }), deleteMessageHandler);

export default router;
