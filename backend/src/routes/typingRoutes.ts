import express from "express";
import { requireAuth } from "@clerk/express";
import {
  getTypingStatusHandler,
  setTypingStatusHandler,
} from "../controllers/typingController";
import { validate } from "../middleware/validate";
import { setTypingSchema, typingParamsSchema } from "../schemas/typing.schema";
import { typingRateLimit } from "../middleware/rateLimit";

const router = express.Router();

router.use(requireAuth());
router.post(
  "/conversations/:conversationId/typing",
  typingRateLimit,
  validate({ params: typingParamsSchema, body: setTypingSchema }),
  setTypingStatusHandler,
);
router.get(
  "/conversations/:conversationId/typing",
  validate({ params: typingParamsSchema }),
  getTypingStatusHandler,
);

export default router;
