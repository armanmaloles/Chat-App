import { z } from "zod";

export const setTypingSchema = z
  .object({
    isTyping: z.boolean(),
    userId: z.string().min(1).optional(),
  })
  .strict();

export const typingParamsSchema = z
  .object({ conversationId: z.string().uuid() })
  .strict();

export type SetTypingInput = z.infer<typeof setTypingSchema>;
