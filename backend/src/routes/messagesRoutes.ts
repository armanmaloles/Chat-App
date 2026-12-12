import express from "express";
import { requireAuth } from "@clerk/express";
import {
  createMessageHandler,
  deleteMessageHandler,
  downloadMessageAttachmentHandler,
  getConversationMessagesHandler,
  getMessageHandler,
  previewMessageAttachmentHandler,
} from "../controllers/messagesController";
import { validate } from "../middleware/validate";
import {
  conversationMessagesParamsSchema,
  conversationMessagesQuerySchema,
  createMessageSchema,
  messageAttachmentParamsSchema,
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
  "/messages/:messageId/attachments/:attachmentIndex/download",
  validate({ params: messageAttachmentParamsSchema }),
  downloadMessageAttachmentHandler,
);
router.get(
  "/messages/:messageId/attachments/:attachmentIndex/preview",
  validate({ params: messageAttachmentParamsSchema }),
  previewMessageAttachmentHandler,
);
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
