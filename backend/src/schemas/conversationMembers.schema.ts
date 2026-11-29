import { z } from "zod";

export const addConversationMemberSchema = z
  .object({ userId: z.string().min(1) })
  .strict();

export const updateConversationMemberSettingsSchema = z
  .object({ notificationsEnabled: z.boolean() })
  .strict();

export const conversationMemberParamsSchema = z
  .object({
    conversationId: z.string().uuid(),
    userId: z.string().min(1),
  })
  .strict();

export type AddConversationMemberInput = z.infer<
  typeof addConversationMemberSchema
>;
export type UpdateConversationMemberSettingsInput = z.infer<
  typeof updateConversationMemberSettingsSchema
>;
