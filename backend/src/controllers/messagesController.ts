import type { Request, Response } from "express";
import {
  deleteMessage,
  getConversationMessages,
  getMessageById,
  sendMessage,
} from "../db/queries";
import { getIo } from "../socket";
import { v2 as cloudinary } from "cloudinary";
import { ENV } from "../config/env";

type ClerkRequest = Request & {
  auth?: {
    userId?: string | null;
  };
};

type AttachmentPayload = {
  dataUrl?: string;
  fileName?: string;
  mimeType?: string;
  fileSize?: number;
  kind?: string;
};

type MessagePayload = {
  senderId: string;
  content?: string;
  attachment?: AttachmentPayload;
  attachments?: AttachmentPayload[];
};

const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;
const allowedMimeTypes = [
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

const uploadAttachment = async (attachment: AttachmentPayload) => {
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

  const result = await cloudinary.uploader.upload(attachment.dataUrl!, {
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
  };
};

export const createMessageHandler = async (req: Request, res: Response) => {
  try {
    const conversationId = Array.isArray(req.params.conversationId)
      ? req.params.conversationId[0]
      : req.params.conversationId;

    const body = req.body as MessagePayload;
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
    const afterParam = typeof req.query.after === "string" ? req.query.after : undefined;
    const afterDate = afterParam ? new Date(afterParam) : undefined;
    const messages = await getConversationMessages(conversationId, afterDate);
    return res.status(200).json(messages);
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

    return res.status(200).json(message);
  } catch (error) {
    console.error("Delete message error:", error);
    return res.status(500).json({ error: "Failed to delete message" });
  }
};
