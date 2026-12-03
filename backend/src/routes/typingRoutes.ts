import express from "express";
import { requireAuth } from "@clerk/express";
import {
  getTypingStatusHandler,
  setTypingStatusHandler,
} from "../controllers/typingController";
import { validate } from "../middleware/validate";
import { setTypingSchema, typingParamsSchema } from "../schemas/typing.schema";

const router = express.Router();

router.use(requireAuth());
router.post(
  "/conversations/:conversationId/typing",
  validate({ params: typingParamsSchema, body: setTypingSchema }),
  setTypingStatusHandler,
);
router.get(
  "/conversations/:conversationId/typing",
  validate({ params: typingParamsSchema }),
  getTypingStatusHandler,
);

export default router;
