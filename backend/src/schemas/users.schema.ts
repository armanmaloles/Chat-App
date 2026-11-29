import { z } from "zod";

const userFields = {
  id: z.string().min(1),
  email: z.string().min(1),
  name: z.string(),
  imageUrl: z.string().nullable().optional(),
  activeStatusEnabled: z.boolean().optional(),
};

export const createUserSchema = z.object(userFields).strict();
export const upsertUserSchema = z.object(userFields).strict();

export const updateUserSchema = z
  .object({
    email: z.string().min(1).optional(),
    name: z.string().optional(),
    imageUrl: z.string().nullable().optional(),
    activeStatusEnabled: z.boolean().optional(),
  })
  .strict();

export const userIdParamsSchema = z
  .object({ id: z.string().min(1) })
  .strict();

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpsertUserInput = z.infer<typeof upsertUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
