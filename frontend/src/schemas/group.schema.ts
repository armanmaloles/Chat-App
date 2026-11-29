import { z } from "zod";

export const groupCreationSchema = z.object({
  name: z.string(),
  memberIds: z.array(z.string().min(1)).min(1, "Select at least one member."),
});

export type GroupCreationInput = z.infer<typeof groupCreationSchema>;
