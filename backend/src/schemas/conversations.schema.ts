import { z } from "zod";

export const createConversationSchema = z
  .object({
    createdBy: z.string().min(1),
    isGroup: z.boolean().optional(),
    name: z.string().nullable().optional(),
  })
  .strict();

export const conversationIdParamsSchema = z
  .object({ conversationId: z.string().uuid() })
  .strict();

export const userConversationsParamsSchema = z
  .object({ userId: z.string().min(1) })
  .strict();

export type CreateConversationInput = z.infer<
  typeof createConversationSchema
>;
