import express from "express";
import { requireAuth } from "@clerk/express";
import {
  createUserHandler,
  getUserHandler,
  updateUserHandler,
  upsertUserHandler,
  getUsersHandler,
  setActiveHandler,
  deleteUserHandler,
  clearActiveHandler
} from "../controllers/usersController";
import { validate } from "../middleware/validate";
import {
  createUserSchema,
  updateUserSchema,
  upsertUserSchema,
  userIdParamsSchema,
} from "../schemas/users.schema";
import { heartbeatRateLimit } from "../middleware/rateLimit";

const router = express.Router();

router.use(requireAuth());

router.post("/users", validate({ body: createUserSchema }), createUserHandler);
router.post("/users/upsert", validate({ body: upsertUserSchema }), upsertUserHandler);
router.post("/users/active", heartbeatRateLimit, setActiveHandler);
router.delete("/users/active", clearActiveHandler);
router.get("/users", getUsersHandler);
router.get("/users/:id", validate({ params: userIdParamsSchema }), getUserHandler);
router.put(
  "/users/:id",
  validate({ params: userIdParamsSchema, body: updateUserSchema }),
  updateUserHandler,
);
router.delete("/users/:id", validate({ params: userIdParamsSchema }), deleteUserHandler);

export default router;
