import { z } from "zod";

export const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;
export const allowedMimeTypes = [
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/csv",
];

export const attachmentSchema = z
  .object({
    dataUrl: z.string().min(1),
    fileName: z.string().optional(),
    mimeType: z.string().min(1),
    fileSize: z.number().finite().min(0).optional(),
    kind: z.string().optional(),
  })
  .strict()
  .superRefine((attachment, context) => {
    if (!allowedMimeTypes.includes(attachment.mimeType)) {
      context.addIssue({
        code: "custom",
        path: ["mimeType"],
        message: "Unsupported file type",
      });
    }

    const dataUrlMatch = attachment.dataUrl.match(
      /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/,
    );
    if (!dataUrlMatch || dataUrlMatch[1] !== attachment.mimeType) {
      context.addIssue({
        code: "custom",
        path: ["dataUrl"],
        message: "Invalid attachment data",
      });
      return;
    }

    if (Buffer.from(dataUrlMatch[2], "base64").length > MAX_ATTACHMENT_SIZE) {
      context.addIssue({
        code: "custom",
        path: ["dataUrl"],
        message: "File too large",
      });
    }
  });

export const createMessageSchema = z
  .object({
    senderId: z.string().min(1),
    content: z.string().nullable().optional(),
    attachment: attachmentSchema.optional(),
    attachments: z.array(attachmentSchema).optional(),
  })
  .strict();

export const messageIdParamsSchema = z
  .object({ messageId: z.string().uuid() })
  .strict();

export const messageAttachmentParamsSchema = z
  .object({
    messageId: z.string().uuid(),
    attachmentIndex: z.coerce.number().int().min(0),
  })
  .strict();

export const conversationMessagesParamsSchema = z
  .object({ conversationId: z.string().uuid() })
  .strict();

export const conversationMessagesQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(20),
    cursor: z.string().min(1).optional(),
    after: z
      .string()
      .refine((value) => !Number.isNaN(new Date(value).getTime()), "Expected a valid date")
      .optional(),
  })
  .strict();

export type CreateMessageInput = z.infer<typeof createMessageSchema>;
export type AttachmentInput = z.infer<typeof attachmentSchema>;
