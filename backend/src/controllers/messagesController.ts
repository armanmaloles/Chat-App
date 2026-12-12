import type { Request, Response } from "express";
import {
  deleteMessage,
  getConversationMessages,
  getConversationMembers,
  getMessageById,
  sendMessage,
  isUserConversationMember,
} from "../db/queries";
import { getIo } from "../socket";
import { cacheKeys, getCachedOrLoad, invalidateConversationCaches } from "../services/cache";
import { v2 as cloudinary } from "cloudinary";
import { ENV } from "../config/env";
import { downloadCloudinaryAttachment } from "../services/cloudinaryAttachments";
import { convertDocumentToPdf } from "../services/documentPreview";
import {
  allowedMimeTypes,
  MAX_ATTACHMENT_SIZE,
  type AttachmentInput,
  type CreateMessageInput,
} from "../schemas/messages.schema";

type ClerkRequest = Request & {
  auth?: {
    userId?: string | null;
  };
};

export type MessageCursor = {
  id: string;
  createdAt: string;
};

const invalidateConversation = async (conversationId: string) => {
  try {
    const members = await getConversationMembers(conversationId);
    await invalidateConversationCaches(
      conversationId,
      members.map((member) => member.userId),
    );
  } catch (error) {
    console.error("Failed to load members for cache invalidation:", error);
    await invalidateConversationCaches(conversationId);
  }
};

export const encodeMessageCursor = (message: MessageCursor): string => {
  const payload = JSON.stringify({
    id: message.id,
    createdAt: message.createdAt,
  });
  return Buffer.from(payload, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
};

export const decodeMessageCursor = (
  cursor: string,
): { id: string; createdAt: Date } => {
  if (!cursor) {
    throw new Error("Invalid cursor");
  }

  try {
    const base64 = cursor.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const decoded = JSON.parse(
      Buffer.from(padded, "base64").toString("utf8"),
    ) as unknown;

    if (!decoded || typeof decoded !== "object") {
      throw new Error("Invalid cursor");
    }

    const payload = decoded as Record<string, unknown>;
    if (
      typeof payload.id !== "string" ||
      typeof payload.createdAt !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.id)
    ) {
      throw new Error("Invalid cursor");
    }

    const timestamp = new Date(payload.createdAt);
    if (
      Number.isNaN(timestamp.getTime()) ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(payload.createdAt)
    ) {
      throw new Error("Invalid cursor");
    }

    return { id: payload.id, createdAt: timestamp };
  } catch {
    throw new Error("Invalid cursor");
  }
};

const uploadAttachment = async (attachment: AttachmentInput) => {
  const mimeType = attachment.mimeType ?? "";
  if (!allowedMimeTypes.includes(mimeType)) {
    throw new Error("Unsupported file type");
  }

  const dataUrlMatch = attachment.dataUrl?.match(
    /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/,
  );
  if (!dataUrlMatch || dataUrlMatch[1] !== mimeType) {
    throw new Error("Invalid attachment data");
  }

  const fileBuffer = Buffer.from(dataUrlMatch[2], "base64");
  if (fileBuffer.length > MAX_ATTACHMENT_SIZE) {
    throw new Error("File too large");
  }

  if (
    !ENV.CLOUDINARY_CLOUD_NAME ||
    !ENV.CLOUDINARY_API_KEY ||
    !ENV.CLOUDINARY_API_SECRET
  ) {
    throw new Error("Cloudinary is not configured");
  }

  cloudinary.config({
    cloud_name: ENV.CLOUDINARY_CLOUD_NAME,
    api_key: ENV.CLOUDINARY_API_KEY,
    api_secret: ENV.CLOUDINARY_API_SECRET,
  });

  const result = await cloudinary.uploader.upload(attachment.dataUrl, {
    resource_type: "auto",
    folder: "chat-app/messages",
    use_filename: true,
    unique_filename: true,
    filename_override: attachment.fileName,
  });

  return {
    fileName: attachment.fileName || "file",
    mimeType,
    fileSize: fileBuffer.length,
    kind: mimeType.startsWith("video/")
      ? "video"
      : mimeType.startsWith("image/")
        ? "image"
        : "document",
    extension: attachment.fileName?.split(".").pop()?.toLowerCase() ?? "",
    url: result.secure_url,
    publicId: result.public_id,
    assetId: result.asset_id,
    resourceType: result.resource_type,
  };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const safeDownloadFileName = (fileName: string) =>
  fileName.replace(/[\\/\r\n"]/g, "_") || "download";

type AttachmentLookupResult =
  | { attachment: Record<string, unknown> }
  | { status: 403 | 404; error: string };

const getMessageAttachmentForMember = async (
  messageId: string,
  attachmentIndex: number,
  userId: string,
): Promise<AttachmentLookupResult> => {
  const message = await getMessageById(messageId);
  if (!message) return { status: 404, error: "Message not found" };
  if (!message.conversationId || !(await isUserConversationMember(message.conversationId, userId))) {
    return { status: 403, error: "Forbidden" };
  }

  let parsedContent: unknown;
  try {
    parsedContent = JSON.parse(message.content);
  } catch {
    return { status: 404, error: "Attachment not found" };
  }
  if (!isRecord(parsedContent)) {
    return { status: 404, error: "Attachment not found" };
  }

  const attachments = Array.isArray(parsedContent.attachments)
    ? parsedContent.attachments
    : parsedContent.attachment
      ? [parsedContent.attachment]
      : [];
  const selectedAttachment = attachments[attachmentIndex];
  if (!isRecord(selectedAttachment)) {
    return { status: 404, error: "Attachment not found" };
  }
  return { attachment: selectedAttachment };
};

const getAttachmentFileName = (attachment: Record<string, unknown>) =>
  typeof attachment.fileName === "string"
    ? safeDownloadFileName(attachment.fileName)
    : "download";

const getAttachmentMimeType = (attachment: Record<string, unknown>) =>
  typeof attachment.mimeType === "string"
    ? attachment.mimeType
    : "application/octet-stream";

const getAttachmentFromRequest = async (
  req: Request,
  res: Response,
) => {
  const userId = (req as ClerkRequest).auth?.userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return undefined;
  }

  const messageId = Array.isArray(req.params.messageId)
    ? req.params.messageId[0]
    : req.params.messageId;
  const attachmentIndex = Number(req.params.attachmentIndex);
  const result = await getMessageAttachmentForMember(
    messageId,
    attachmentIndex,
    userId,
  );
  if ("error" in result) {
    res.status(result.status).json({ error: result.error });
    return undefined;
  }
  return result.attachment;
};

export const downloadMessageAttachmentHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const attachment = await getAttachmentFromRequest(req, res);
    if (!attachment) return;

    const fileName = getAttachmentFileName(attachment);
    const fileBuffer = await downloadCloudinaryAttachment(attachment, fileName);
    res.type(getAttachmentMimeType(attachment));
    res.attachment(fileName);
    return res.status(200).send(fileBuffer);
  } catch (error) {
    console.error("Download attachment error:", error);
    const status = error instanceof Error && error.message === "Cloudinary is not configured"
      ? 503
      : 502;
    return res.status(status).json({
      error: status === 503 ? "Cloudinary is not configured" : "Failed to download attachment",
    });
  }
};

const previewableMimeTypes = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/csv",
]);

const browserPreviewMimeTypes = new Set([
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

export const previewMessageAttachmentHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const attachment = await getAttachmentFromRequest(req, res);
    if (!attachment) return;

    const mimeType = getAttachmentMimeType(attachment);
    if (!previewableMimeTypes.has(mimeType)) {
      return res.status(415).json({ error: "This file type cannot be previewed" });
    }

    const fileName = getAttachmentFileName(attachment);
    const fileBuffer = await downloadCloudinaryAttachment(attachment, fileName);
    if (browserPreviewMimeTypes.has(mimeType)) {
      res.type(mimeType);
      return res.status(200).send(fileBuffer);
    }

    const previewBuffer = mimeType === "application/pdf"
      ? fileBuffer
      : await convertDocumentToPdf(fileBuffer, fileName);

    res.type("application/pdf");
    res.setHeader("Content-Disposition", 'inline; filename="preview.pdf"');
    return res.status(200).send(previewBuffer);
  } catch (error) {
    console.error("Preview attachment error:", error);
    const status = error instanceof Error && error.message === "Cloudinary is not configured"
      ? 503
      : 502;
    return res.status(status).json({
      error: status === 503
        ? "Cloudinary is not configured"
        : "Failed to generate document preview",
    });
  }
};

export const createMessageHandler = async (req: Request, res: Response) => {
  try {
    const conversationId = Array.isArray(req.params.conversationId)
      ? req.params.conversationId[0]
      : req.params.conversationId;

    const body = req.body as CreateMessageInput;
    const userId = (req as ClerkRequest).auth?.userId;

    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    if (!body.senderId || typeof body.senderId !== "string") {
      return res.status(400).json({ error: "senderId is required" });
    }
    if (body.senderId !== userId) {
      return res.status(403).json({ error: "Forbidden" });
    }
    if (!(await isUserConversationMember(conversationId, userId))) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const attachments = Array.isArray(body.attachments)
      ? body.attachments
      : body.attachment
      ? [body.attachment]
      : [];
    const content = typeof body.content === "string" ? body.content : "";

    let storedContent = content;

    if (attachments.length > 0) {
      const validatedAttachments = await Promise.all(
        attachments.map(uploadAttachment),
      );

      storedContent = JSON.stringify({
        text: content,
        attachments: validatedAttachments,
      });
    }

    const message = await sendMessage({
      conversationId,
      senderId: body.senderId,
      content: storedContent,
    });

    if (message) {
      await invalidateConversation(conversationId);
    }

    // Emit real-time update to conversation room
    try {
      if (message && message.id) {
        const fullMessage = await getMessageById(message.id);
        try {
          const io = getIo();
          const room = fullMessage?.conversation?.id || conversationId;
          io.to(room).emit("message.created", fullMessage || message);
        } catch (e) {
          // Socket not initialized yet - ignore
        }
      }
    } catch (e) {
      console.error("Failed to emit message.created", e);
    }

    return res.status(201).json(message);
  } catch (error) {
    console.error("Create message error:", error);
    const message = error instanceof Error ? error.message : "";
    if (
      message === "Unsupported file type" ||
      message === "Invalid attachment data" ||
      message === "File too large"
    ) {
      return res.status(400).json({ error: message });
    }
    if (message === "Cloudinary is not configured") {
      return res.status(503).json({ error: message });
    }
    return res.status(500).json({ error: "Failed to send message" });
  }
};

export const getMessageHandler = async (req: Request, res: Response) => {
  try {
    const messageId = Array.isArray(req.params.messageId) ? req.params.messageId[0] : req.params.messageId;
    const message = await getMessageById(messageId);

    if (!message) {
      return res.status(404).json({ error: "Message not found" });
    }

    return res.status(200).json(message);
  } catch (error) {
    console.error("Get message error:", error);
    return res.status(500).json({ error: "Failed to fetch message" });
  }
};

export const getConversationMessagesHandler = async (req: Request, res: Response) => {
  try {
    const conversationId = Array.isArray(req.params.conversationId)
      ? req.params.conversationId[0]
      : req.params.conversationId;
    const userId = (req as ClerkRequest).auth?.userId;
    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const isMember = await isUserConversationMember(conversationId, userId);
    if (!isMember) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const limitValue = typeof req.query.limit === "number"
      ? req.query.limit
      : typeof req.query.limit === "string"
        ? Number(req.query.limit)
        : 20;
    const limit = Number.isInteger(limitValue)
      ? Math.min(100, Math.max(1, limitValue))
      : 20;

    const cursorParam =
      typeof req.query.cursor === "string" ? req.query.cursor : undefined;
    let cursor:
      | { id: string; createdAt: Date }
      | undefined;
    if (cursorParam) {
      try {
        cursor = decodeMessageCursor(cursorParam);
      } catch {
        return res.status(400).json({ error: "Invalid cursor" });
      }
    }

    const afterParam = typeof req.query.after === "string" ? req.query.after : undefined;
    const afterDate = afterParam ? new Date(afterParam) : undefined;
    if (afterParam && (!afterDate || Number.isNaN(afterDate.getTime()))) {
      return res.status(400).json({ error: "Invalid after timestamp" });
    }

    const loadPage = async () => {
      const messages = await getConversationMessages(
        conversationId,
        limit + 1,
        cursor,
        afterDate,
      );
      const hasMore = messages.length > limit;
      const page = messages.slice(0, limit);
      const lastMessage = page[page.length - 1];
      const nextCursor = hasMore && lastMessage
        ? encodeMessageCursor({
            id: lastMessage.id,
            createdAt: lastMessage.createdAt.toISOString(),
          })
        : null;

      return {
        success: true,
        data: page,
        pagination: {
          limit,
          hasMore,
          nextCursor,
        },
      };
    };

    const isRecentFirstPage = limit === 20 && !cursor && !afterDate;
    const result = isRecentFirstPage
      ? await getCachedOrLoad(
          cacheKeys.messages(conversationId),
          90,
          loadPage,
        )
      : await loadPage();

    return res.status(200).json(result);
  } catch (error) {
    console.error("Get conversation messages error:", error);
    return res.status(500).json({ error: "Failed to fetch messages" });
  }
};

export const deleteMessageHandler = async (req: Request, res: Response) => {
  try {
    const authReq = req as ClerkRequest;
    const userId = authReq.auth?.userId;
    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const messageId = Array.isArray(req.params.messageId) ? req.params.messageId[0] : req.params.messageId;
    const existingMessage = await getMessageById(messageId);

    if (!existingMessage) {
      return res.status(404).json({ error: "Message not found" });
    }

    if (existingMessage.senderId !== userId) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const deletedContent = JSON.stringify({
      deleted: true,
      deletedById: existingMessage.senderId,
      deletedByName: existingMessage.sender?.name || "Unknown",
    });

    const message = await deleteMessage(messageId, deletedContent);

    if (!message) {
      return res.status(404).json({ error: "Message not found" });
    }

    if (existingMessage.conversationId) {
      await invalidateConversation(existingMessage.conversationId);
    }

    return res.status(200).json(message);
  } catch (error) {
    console.error("Delete message error:", error);
    return res.status(500).json({ error: "Failed to delete message" });
  }
};
