import express from "express";
import { requireAuth } from "@clerk/express";
import {
  createConversationHandler,
  getConversationHandler,
  getUserConversationsHandler,
} from "../controllers/conversationsController";
import { validate } from "../middleware/validate";
import {
  conversationIdParamsSchema,
  createConversationSchema,
  userConversationsParamsSchema,
} from "../schemas/conversations.schema";
import { conversationCreateRateLimit } from "../middleware/rateLimit";

const router = express.Router();

router.use(requireAuth());

router.post(
  "/conversations",
  conversationCreateRateLimit,
  validate({ body: createConversationSchema }),
  createConversationHandler,
);
router.get(
  "/conversations/:conversationId",
  validate({ params: conversationIdParamsSchema }),
  getConversationHandler,
);
router.get(
  "/users/:userId/conversations",
  validate({ params: userConversationsParamsSchema }),
  getUserConversationsHandler,
);

export default router;
