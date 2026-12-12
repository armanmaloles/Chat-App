import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMessageHandler,
  decodeMessageCursor,
  deleteMessageHandler,
  downloadMessageAttachmentHandler,
  encodeMessageCursor,
  getConversationMessagesHandler,
  getMessageHandler,
  previewMessageAttachmentHandler,
} from "../../src/controllers/messagesController";
import { convertDocumentToPdf } from "../../src/services/documentPreview";
import {
  deleteMessage,
  getConversationMessages,
  getConversationMembers,
  getMessageById,
  sendMessage,
  isUserConversationMember,
} from "../../src/db/queries";
import { getIo } from "../../src/socket";
import { v2 as cloudinary } from "cloudinary";

const cloudinaryEnv = vi.hoisted(() => ({
  CLOUDINARY_CLOUD_NAME: undefined as string | undefined,
  CLOUDINARY_API_KEY: undefined as string | undefined,
  CLOUDINARY_API_SECRET: undefined as string | undefined,
}));

vi.mock("../../src/db/queries", () => ({
  deleteMessage: vi.fn(),
  getConversationMessages: vi.fn(),
  getConversationMembers: vi.fn(),
  getMessageById: vi.fn(),
  sendMessage: vi.fn(),
  isUserConversationMember: vi.fn(),
}));
vi.mock("../../src/config/redis", () => ({ redisClient: null }));
vi.mock("../../src/services/documentPreview", () => ({
  convertDocumentToPdf: vi.fn(),
}));

vi.mock("../../src/socket", () => ({
  getIo: vi.fn(),
}));

vi.mock("../../src/config/env", () => ({
  ENV: cloudinaryEnv,
}));

vi.mock("cloudinary", () => ({
  v2: {
    config: vi.fn(),
    uploader: { upload: vi.fn() },
    api: { resource: vi.fn() },
    utils: {
      api_sign_request: vi.fn(),
      api_url: vi.fn(() => "https://api.cloudinary.com/v1_1/test-cloud/asset/download"),
    },
  },
}));

const createRequest = (overrides: Record<string, unknown> = {}) =>
  ({ params: {}, body: {}, query: {}, ...overrides }) as unknown as Request;

const createResponse = () =>
  ({
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
    send: vi.fn(),
    type: vi.fn().mockReturnThis(),
    attachment: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
  }) as unknown as Response;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getConversationMembers).mockResolvedValue([] as never);
  vi.mocked(isUserConversationMember).mockResolvedValue(true);
  Object.assign(cloudinaryEnv, {
    CLOUDINARY_CLOUD_NAME: undefined,
    CLOUDINARY_API_KEY: undefined,
    CLOUDINARY_API_SECRET: undefined,
  });
});

describe("createMessageHandler", () => {
  it("rejects requests without an authenticated user", async () => {
    const response = createResponse();

    await createMessageHandler(
      createRequest({ params: { conversationId: "conversation-1" }, body: {} }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(401);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("requires a sender ID", async () => {
    const response = createResponse();

    await createMessageHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
        body: {},
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({ error: "senderId is required" });
  });

  it("rejects messages sent on behalf of another user", async () => {
    const response = createResponse();

    await createMessageHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
        body: { senderId: "user-2" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(403);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("rejects message sends from non-members before persisting content", async () => {
    vi.mocked(isUserConversationMember).mockResolvedValue(false);
    const response = createResponse();

    await createMessageHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
        body: { senderId: "user-1", content: "Hello" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(403);
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("sends a message and emits the created event", async () => {
    const message = { id: "message-1", content: "Hello" };
    const socket = { to: vi.fn().mockReturnThis(), emit: vi.fn() };
    vi.mocked(sendMessage).mockResolvedValue(message as never);
    vi.mocked(getMessageById).mockResolvedValue(undefined as never);
    vi.mocked(getIo).mockReturnValue(socket as never);
    const response = createResponse();

    await createMessageHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
        body: { senderId: "user-1", content: "Hello" },
      }),
      response,
    );

    expect(sendMessage).toHaveBeenCalledWith({
      conversationId: "conversation-1",
      senderId: "user-1",
      content: "Hello",
    });
    expect(socket.to).toHaveBeenCalledWith("conversation-1");
    expect(socket.emit).toHaveBeenCalledWith("message.created", message);
    expect(response.status).toHaveBeenCalledWith(201);
    expect(response.json).toHaveBeenCalledWith(message);
  });

  it("continues sending when conversation members cannot be loaded for cache invalidation", async () => {
    vi.mocked(sendMessage).mockResolvedValue({ id: "message-1" } as never);
    vi.mocked(getConversationMembers).mockRejectedValue(
      new Error("members unavailable"),
    );
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const response = createResponse();

    await createMessageHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
        body: { senderId: "user-1", content: "Hello" },
      }),
      response,
    );

    expect(consoleError).toHaveBeenCalledWith(
      "Failed to load members for cache invalidation:",
      expect.objectContaining({ message: "members unavailable" }),
    );
    expect(response.status).toHaveBeenCalledWith(201);
  });

  it("rejects unsupported attachment types", async () => {
    const response = createResponse();
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await createMessageHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
        body: {
          senderId: "user-1",
          attachment: {},
        },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({ error: "Unsupported file type" });
  });

  it("rejects attachment data whose content type does not match", async () => {
    const response = createResponse();
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await createMessageHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
        body: {
          senderId: "user-1",
          attachment: { mimeType: "image/png", dataUrl: "data:image/jpeg;base64,YQ==" },
        },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({ error: "Invalid attachment data" });
  });

  it("rejects attachment data without a valid data URL", async () => {
    const response = createResponse();
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await createMessageHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
        body: {
          senderId: "user-1",
          attachment: { mimeType: "image/png" },
        },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({ error: "Invalid attachment data" });
  });

  it("rejects attachments larger than the maximum supported size", async () => {
    const oversizedData = Buffer.alloc(10 * 1024 * 1024 + 1).toString("base64");
    const response = createResponse();
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await createMessageHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
        body: {
          senderId: "user-1",
          attachment: {
            mimeType: "image/png",
            dataUrl: `data:image/png;base64,${oversizedData}`,
          },
        },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({ error: "File too large" });
  });

  it("returns 503 when Cloudinary is not configured", async () => {
    const response = createResponse();
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await createMessageHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
        body: {
          senderId: "user-1",
          attachment: { mimeType: "image/png", dataUrl: "data:image/png;base64,YQ==" },
        },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(503);
    expect(response.json).toHaveBeenCalledWith({
      error: "Cloudinary is not configured",
    });
  });

  it("uploads supported attachments before sending the message", async () => {
    Object.assign(cloudinaryEnv, {
      CLOUDINARY_CLOUD_NAME: "test-cloud",
      CLOUDINARY_API_KEY: "test-key",
      CLOUDINARY_API_SECRET: "test-secret",
    });
    vi.mocked(cloudinary.uploader.upload).mockResolvedValue({
      secure_url: "https://example.test/image.png",
      public_id: "image-1",
      asset_id: "asset-1",
      resource_type: "image",
    } as never);
    vi.mocked(sendMessage).mockResolvedValue({ id: "message-1" } as never);
    vi.mocked(getIo).mockImplementation(() => {
      throw new Error("socket unavailable");
    });
    const response = createResponse();

    await createMessageHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
        body: {
          senderId: "user-1",
          content: "caption",
          attachment: {
            fileName: "photo.PNG",
            mimeType: "image/png",
            dataUrl: "data:image/png;base64,YQ==",
          },
        },
      }),
      response,
    );

    expect(cloudinary.config).toHaveBeenCalledWith({
      cloud_name: "test-cloud",
      api_key: "test-key",
      api_secret: "test-secret",
    });
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        content: JSON.stringify({
          text: "caption",
          attachments: [
            {
              fileName: "photo.PNG",
              mimeType: "image/png",
              fileSize: 1,
              kind: "image",
              extension: "png",
              url: "https://example.test/image.png",
              publicId: "image-1",
              assetId: "asset-1",
              resourceType: "image",
            },
          ],
        }),
      }),
    );
    expect(response.status).toHaveBeenCalledWith(201);
  });

  it("handles video and document attachments in the attachments array", async () => {
    Object.assign(cloudinaryEnv, {
      CLOUDINARY_CLOUD_NAME: "test-cloud",
      CLOUDINARY_API_KEY: "test-key",
      CLOUDINARY_API_SECRET: "test-secret",
    });
    vi.mocked(cloudinary.uploader.upload).mockResolvedValue({
      secure_url: "https://example.test/file",
      public_id: "file-1",
    } as never);
    vi.mocked(sendMessage).mockResolvedValue(null as never);
    const response = createResponse();

    await createMessageHandler(
      createRequest({
        params: { conversationId: ["conversation-1"] },
        auth: { userId: "user-1" },
        body: {
          senderId: "user-1",
          attachments: [
            { mimeType: "video/mp4", dataUrl: "data:video/mp4;base64,YQ==" },
            {
              fileName: "report.PDF",
              mimeType: "application/pdf",
              dataUrl: "data:application/pdf;base64,YQ==",
            },
          ],
        },
      }),
      response,
    );

    const savedContent = JSON.parse(vi.mocked(sendMessage).mock.calls[0][0].content);
    expect(savedContent.attachments).toEqual([
      {
        fileName: "file",
        mimeType: "video/mp4",
        fileSize: 1,
        kind: "video",
        extension: "",
        url: "https://example.test/file",
        publicId: "file-1",
      },
      {
        fileName: "report.PDF",
        mimeType: "application/pdf",
        fileSize: 1,
        kind: "document",
        extension: "pdf",
        url: "https://example.test/file",
        publicId: "file-1",
      },
    ]);
    expect(getMessageById).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(201);
  });

  it("returns success if loading a sent message for socket emission fails", async () => {
    vi.mocked(sendMessage).mockResolvedValue({ id: "message-1" } as never);
    vi.mocked(getMessageById).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await createMessageHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
        body: { senderId: "user-1", content: "Hello" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(201);
    expect(response.json).toHaveBeenCalledWith({ id: "message-1" });
  });

  it("returns 500 when sending a message fails unexpectedly", async () => {
    vi.mocked(sendMessage).mockRejectedValue("database down");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await createMessageHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
        body: { senderId: "user-1", content: "Hello" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({ error: "Failed to send message" });
  });
});

describe("message retrieval and deletion handlers", () => {
  it("downloads attachments through Cloudinary's signed API for conversation members", async () => {
    Object.assign(cloudinaryEnv, {
      CLOUDINARY_CLOUD_NAME: "test-cloud",
      CLOUDINARY_API_KEY: "test-key",
      CLOUDINARY_API_SECRET: "test-secret",
    });
    vi.mocked(getMessageById).mockResolvedValue({
      conversationId: "conversation-1",
      content: JSON.stringify({
        attachments: [
          {
            fileName: "report.pdf",
            mimeType: "application/pdf",
            publicId: "messages/report",
            url: "https://res.cloudinary.com/test-cloud/image/upload/v123/messages/report.pdf",
          },
        ],
      }),
    } as never);
    vi.mocked(cloudinary.api.resource).mockResolvedValue({
      asset_id: "asset-1",
    } as never);
    vi.mocked(cloudinary.utils.api_sign_request).mockReturnValue("signed");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3])),
    );
    const response = createResponse();

    await downloadMessageAttachmentHandler(
      createRequest({
        params: {
          messageId: "123e4567-e89b-42d3-a456-426614174000",
          attachmentIndex: "0",
        },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(cloudinary.utils.api_sign_request).toHaveBeenCalledWith(
      expect.objectContaining({
        asset_id: "asset-1",
        attachment: true,
        target_filename: "report.pdf",
      }),
      "test-secret",
    );
    expect(cloudinary.api.resource).toHaveBeenCalledWith(
      "messages/report",
      { resource_type: "image", type: "upload" },
    );
    const requestedUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(requestedUrl.pathname).toBe("/v1_1/test-cloud/asset/download");
    expect(requestedUrl.searchParams.get("api_key")).toBe("test-key");
    expect(requestedUrl.searchParams.get("signature")).toBe("signed");
    expect(response.type).toHaveBeenCalledWith("application/pdf");
    expect(response.attachment).toHaveBeenCalledWith("report.pdf");
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.send).toHaveBeenCalledWith(Buffer.from([1, 2, 3]));
    fetchMock.mockRestore();
  });

  it("rejects attachment downloads for non-members", async () => {
    vi.mocked(getMessageById).mockResolvedValue({
      conversationId: "conversation-1",
      content: JSON.stringify({ attachments: [{ assetId: "asset-1" }] }),
    } as never);
    vi.mocked(isUserConversationMember).mockResolvedValue(false);
    const response = createResponse();

    await downloadMessageAttachmentHandler(
      createRequest({
        params: {
          messageId: "123e4567-e89b-42d3-a456-426614174000",
          attachmentIndex: "0",
        },
        auth: { userId: "user-2" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(403);
    expect(cloudinary.utils.api_sign_request).not.toHaveBeenCalled();
  });

  it("converts presentation documents to PDF for page previews", async () => {
    Object.assign(cloudinaryEnv, {
      CLOUDINARY_CLOUD_NAME: "test-cloud",
      CLOUDINARY_API_KEY: "test-key",
      CLOUDINARY_API_SECRET: "test-secret",
    });
    const sourceBuffer = Buffer.from([1, 2, 3]);
    const pdfBuffer = Buffer.from("%PDF-preview");
    vi.mocked(getMessageById).mockResolvedValue({
      conversationId: "conversation-1",
      content: JSON.stringify({
        attachments: [
          {
            assetId: "asset-pptx",
            fileName: "slides.pptx",
            mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          },
        ],
      }),
    } as never);
    vi.mocked(convertDocumentToPdf).mockResolvedValue(pdfBuffer);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(sourceBuffer),
    );
    const response = createResponse();

    await previewMessageAttachmentHandler(
      createRequest({
        params: {
          messageId: "123e4567-e89b-42d3-a456-426614174000",
          attachmentIndex: "0",
        },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(convertDocumentToPdf).toHaveBeenCalledWith(
      sourceBuffer,
      "slides.pptx",
    );
    expect(response.type).toHaveBeenCalledWith("application/pdf");
    expect(response.setHeader).toHaveBeenCalledWith(
      "Content-Disposition",
      'inline; filename="preview.pdf"',
    );
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.send).toHaveBeenCalledWith(pdfBuffer);
    fetchMock.mockRestore();
  });

  it("returns Excel bytes for browser-side workbook previews", async () => {
    Object.assign(cloudinaryEnv, {
      CLOUDINARY_CLOUD_NAME: "test-cloud",
      CLOUDINARY_API_KEY: "test-key",
      CLOUDINARY_API_SECRET: "test-secret",
    });
    const workbookBuffer = Buffer.from([1, 2, 3]);
    vi.mocked(getMessageById).mockResolvedValue({
      conversationId: "conversation-1",
      content: JSON.stringify({
        attachments: [
          {
            assetId: "asset-xlsx",
            fileName: "report.xlsx",
            mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          },
        ],
      }),
    } as never);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(workbookBuffer),
    );
    const response = createResponse();

    await previewMessageAttachmentHandler(
      createRequest({
        params: {
          messageId: "123e4567-e89b-42d3-a456-426614174000",
          attachmentIndex: "0",
        },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(convertDocumentToPdf).not.toHaveBeenCalled();
    expect(response.type).toHaveBeenCalledWith(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.send).toHaveBeenCalledWith(workbookBuffer);
    fetchMock.mockRestore();
  });

  it("returns DOCX bytes for browser-side page rendering", async () => {
    Object.assign(cloudinaryEnv, {
      CLOUDINARY_CLOUD_NAME: "test-cloud",
      CLOUDINARY_API_KEY: "test-key",
      CLOUDINARY_API_SECRET: "test-secret",
    });
    const docxBuffer = Buffer.from([1, 2, 3]);
    vi.mocked(getMessageById).mockResolvedValue({
      conversationId: "conversation-1",
      content: JSON.stringify({
        attachments: [
          {
            assetId: "asset-docx",
            fileName: "report.docx",
            mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          },
        ],
      }),
    } as never);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(docxBuffer),
    );
    const response = createResponse();

    await previewMessageAttachmentHandler(
      createRequest({
        params: {
          messageId: "123e4567-e89b-42d3-a456-426614174000",
          attachmentIndex: "0",
        },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(convertDocumentToPdf).not.toHaveBeenCalled();
    expect(response.type).toHaveBeenCalledWith(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.send).toHaveBeenCalledWith(docxBuffer);
    fetchMock.mockRestore();
  });

  it("encodes and validates pagination cursors", () => {
    const message = {
      id: "123e4567-e89b-42d3-a456-426614174000",
      createdAt: "2026-01-02T03:04:05.000Z",
    };
    const cursor = encodeMessageCursor(message);

    expect(decodeMessageCursor(cursor)).toEqual({
      id: message.id,
      createdAt: new Date(message.createdAt),
    });
    expect(() => decodeMessageCursor("")).toThrow("Invalid cursor");
    expect(() =>
      decodeMessageCursor(Buffer.from("null").toString("base64")),
    ).toThrow("Invalid cursor");
    expect(() =>
      decodeMessageCursor(Buffer.from("{bad").toString("base64")),
    ).toThrow("Invalid cursor");
    expect(() =>
      decodeMessageCursor(
        Buffer.from(
          JSON.stringify({ id: "not-a-uuid", createdAt: message.createdAt }),
        ).toString("base64"),
      ),
    ).toThrow("Invalid cursor");
    expect(() =>
      decodeMessageCursor(
        Buffer.from(
          JSON.stringify({ id: message.id, createdAt: "not-a-date" }),
        ).toString("base64"),
      ),
    ).toThrow("Invalid cursor");
  });

  it("returns a message by ID", async () => {
    const message = { id: "message-1" };
    vi.mocked(getMessageById).mockResolvedValue(message as never);
    const response = createResponse();

    await getMessageHandler(
      createRequest({ params: { messageId: ["message-1"] } }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith(message);
  });

  it("returns 404 when a message does not exist", async () => {
    vi.mocked(getMessageById).mockResolvedValue(undefined as never);
    const response = createResponse();

    await getMessageHandler(
      createRequest({ params: { messageId: "missing" } }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(404);
  });

  it("returns 500 when retrieving a message fails", async () => {
    vi.mocked(getMessageById).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await getMessageHandler(
      createRequest({ params: { messageId: "message-1" } }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({ error: "Failed to fetch message" });
  });

  it("returns messages filtered by an after date", async () => {
    const messages = [{ id: "message-2" }];
    const after = "2026-01-02T03:04:05.000Z";
    vi.mocked(getConversationMessages).mockResolvedValue(messages as never);
    const response = createResponse();

    await getConversationMessagesHandler(
      createRequest({
        params: { conversationId: ["conversation-1"] },
        query: { after },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(getConversationMessages).toHaveBeenCalledWith(
      "conversation-1",
      21,
      undefined,
      new Date(after),
    );
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      data: messages,
      pagination: expect.objectContaining({ limit: 20, hasMore: false }),
    }));
  });

  it("requires authentication and conversation membership to list messages", async () => {
    const unauthenticated = createResponse();
    await getConversationMessagesHandler(
      createRequest({ params: { conversationId: "conversation-1" } }),
      unauthenticated,
    );
    expect(unauthenticated.status).toHaveBeenCalledWith(401);

    vi.mocked(isUserConversationMember).mockResolvedValue(false);
    const forbidden = createResponse();
    await getConversationMessagesHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        auth: { userId: "user-1" },
      }),
      forbidden,
    );
    expect(forbidden.status).toHaveBeenCalledWith(403);
    expect(getConversationMessages).not.toHaveBeenCalled();
  });

  it("rejects malformed cursors and after timestamps", async () => {
    const cursorResponse = createResponse();
    await getConversationMessagesHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        query: { cursor: "malformed" },
        auth: { userId: "user-1" },
      }),
      cursorResponse,
    );
    expect(cursorResponse.status).toHaveBeenCalledWith(400);
    expect(cursorResponse.json).toHaveBeenCalledWith({ error: "Invalid cursor" });

    const afterResponse = createResponse();
    await getConversationMessagesHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        query: { after: "not-a-timestamp" },
        auth: { userId: "user-1" },
      }),
      afterResponse,
    );
    expect(afterResponse.status).toHaveBeenCalledWith(400);
    expect(afterResponse.json).toHaveBeenCalledWith({
      error: "Invalid after timestamp",
    });
  });

  it("paginates using a cursor and returns the next cursor when more messages exist", async () => {
    const boundary = {
      id: "123e4567-e89b-42d3-a456-426614174000",
      createdAt: "2026-01-02T03:04:05.000Z",
    };
    const cursor = encodeMessageCursor(boundary);
    const after = "2026-01-01T00:00:00.000Z";
    const pageMessages = [
      { id: boundary.id, createdAt: new Date(boundary.createdAt) },
      {
        id: "123e4567-e89b-42d3-a456-426614174001",
        createdAt: new Date("2026-01-02T03:03:00.000Z"),
      },
    ];
    vi.mocked(getConversationMessages).mockResolvedValue(pageMessages as never);
    const response = createResponse();

    await getConversationMessagesHandler(
      createRequest({
        params: { conversationId: ["conversation-1"] },
        query: { limit: "1", cursor, after },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(getConversationMessages).toHaveBeenCalledWith(
      "conversation-1",
      2,
      { id: boundary.id, createdAt: new Date(boundary.createdAt) },
      new Date(after),
    );
    const payload = vi.mocked(response.json).mock.calls[0][0] as {
      pagination: { hasMore: boolean; nextCursor: string | null };
    };
    expect(payload.pagination.hasMore).toBe(true);
    expect(decodeMessageCursor(payload.pagination.nextCursor ?? "")).toEqual({
      id: boundary.id,
      createdAt: new Date(boundary.createdAt),
    });
  });

  it("returns 500 when conversation message lookup fails", async () => {
    vi.mocked(getConversationMessages).mockRejectedValue(
      new Error("database down"),
    );
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await getConversationMessagesHandler(
      createRequest({
        params: { conversationId: "conversation-1" },
        query: { after: ["not-a-string"] },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(getConversationMessages).toHaveBeenCalledWith("conversation-1", 21, undefined, undefined);
    expect(response.status).toHaveBeenCalledWith(500);
  });

  it("requires authentication to delete a message", async () => {
    const response = createResponse();

    await deleteMessageHandler(
      createRequest({ params: { messageId: "message-1" } }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(401);
    expect(getMessageById).not.toHaveBeenCalled();
  });

  it("returns 404 when deleting a missing message", async () => {
    vi.mocked(getMessageById).mockResolvedValue(undefined as never);
    const response = createResponse();

    await deleteMessageHandler(
      createRequest({
        params: { messageId: "missing" },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(404);
  });

  it("prevents users from deleting another sender's message", async () => {
    vi.mocked(getMessageById).mockResolvedValue({ senderId: "user-2" } as never);
    const response = createResponse();

    await deleteMessageHandler(
      createRequest({
        params: { messageId: ["message-1"] },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(403);
    expect(deleteMessage).not.toHaveBeenCalled();
  });

  it("soft-deletes the sender's message", async () => {
    const existing = { senderId: "user-1", sender: {} };
    const deleted = { id: "message-1", content: "deleted" };
    vi.mocked(getMessageById).mockResolvedValue(existing as never);
    vi.mocked(deleteMessage).mockResolvedValue(deleted as never);
    const response = createResponse();

    await deleteMessageHandler(
      createRequest({
        params: { messageId: "message-1" },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(deleteMessage).toHaveBeenCalledWith(
      "message-1",
      JSON.stringify({
        deleted: true,
        deletedById: "user-1",
        deletedByName: "Unknown",
      }),
    );
    expect(response.status).toHaveBeenCalledWith(200);
    expect(response.json).toHaveBeenCalledWith(deleted);
  });

  it("invalidates conversation caches after deleting a conversation message", async () => {
    vi.mocked(getMessageById).mockResolvedValue({
      senderId: "user-1",
      conversationId: "conversation-1",
    } as never);
    vi.mocked(deleteMessage).mockResolvedValue({ id: "message-1" } as never);

    const response = createResponse();
    await deleteMessageHandler(
      createRequest({
        params: { messageId: "message-1" },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(getConversationMembers).toHaveBeenCalledWith("conversation-1");
    expect(response.status).toHaveBeenCalledWith(200);
  });

  it("returns 404 when deletion does not update a message", async () => {
    vi.mocked(getMessageById).mockResolvedValue({ senderId: "user-1" } as never);
    vi.mocked(deleteMessage).mockResolvedValue(undefined as never);
    const response = createResponse();

    await deleteMessageHandler(
      createRequest({
        params: { messageId: "message-1" },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.json).toHaveBeenCalledWith({ error: "Message not found" });
  });

  it("returns 500 when message deletion fails", async () => {
    vi.mocked(getMessageById).mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = createResponse();

    await deleteMessageHandler(
      createRequest({
        params: { messageId: "message-1" },
        auth: { userId: "user-1" },
      }),
      response,
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({ error: "Failed to delete message" });
  });
});
