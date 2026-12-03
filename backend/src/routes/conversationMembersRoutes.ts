import express from "express";
import { requireAuth } from "@clerk/express";
import {
  addMemberHandler,
  getConversationMembersHandler,
  removeMemberHandler,
  updateConversationMemberSettingsHandler,
} from "../controllers/conversationMembersController";
import { validate } from "../middleware/validate";
import {
  addConversationMemberSchema,
  conversationMemberParamsSchema,
  updateConversationMemberSettingsSchema,
} from "../schemas/conversationMembers.schema";
import { conversationIdParamsSchema } from "../schemas/conversations.schema";

const router = express.Router();

router.use(requireAuth());

router.get(
  "/conversations/:conversationId/members",
  validate({ params: conversationIdParamsSchema }),
  getConversationMembersHandler,
);
router.post(
  "/conversations/:conversationId/members",
  validate({ params: conversationIdParamsSchema, body: addConversationMemberSchema }),
  addMemberHandler,
);
router.put(
  "/conversations/:conversationId/members/:userId/settings",
  validate({
    params: conversationMemberParamsSchema,
    body: updateConversationMemberSettingsSchema,
  }),
  updateConversationMemberSettingsHandler,
);
router.delete(
  "/conversations/:conversationId/members/:userId",
  validate({ params: conversationMemberParamsSchema }),
  removeMemberHandler,
);

export default router;
