import { describe, expect, it } from "vitest";
import { envSchema } from "../../src/config/env";
import {
  addConversationMemberSchema,
  conversationMemberParamsSchema,
  updateConversationMemberSettingsSchema,
} from "../../src/schemas/conversationMembers.schema";
import {
  conversationIdParamsSchema,
  createConversationSchema,
  userConversationsParamsSchema,
} from "../../src/schemas/conversations.schema";
import {
  attachmentSchema,
  conversationMessagesParamsSchema,
  conversationMessagesQuerySchema,
  createMessageSchema,
  MAX_ATTACHMENT_SIZE,
  messageIdParamsSchema,
} from "../../src/schemas/messages.schema";
import {
  createUserSchema,
  updateUserSchema,
  upsertUserSchema,
  userIdParamsSchema,
} from "../../src/schemas/users.schema";
import { setTypingSchema, typingParamsSchema } from "../../src/schemas/typing.schema";

const uuid = "123e4567-e89b-42d3-a456-426614174000";

describe("message schemas", () => {
  it("validates attachment payloads and numeric boundaries", () => {
    const valid = {
      dataUrl: "data:image/png;base64,AA==",
      mimeType: "image/png",
      fileSize: 10 * 1024 * 1024,
    };

    expect(attachmentSchema.safeParse(valid).success).toBe(true);
    expect(attachmentSchema.safeParse({ ...valid, fileSize: -1 }).success).toBe(false);
    expect(attachmentSchema.safeParse({ ...valid, fileSize: "10" }).success).toBe(false);
    expect(attachmentSchema.safeParse({ dataUrl: "data:image/png;base64,AA==" }).success).toBe(false);
    expect(attachmentSchema.safeParse({ ...valid, mimeType: "text/plain" }).success).toBe(false);
    expect(attachmentSchema.safeParse({ ...valid, dataUrl: "not-a-data-url" }).success).toBe(false);

    const dataAtLimit = `data:image/png;base64,${Buffer.alloc(MAX_ATTACHMENT_SIZE).toString("base64")}`;
    const dataOverLimit = `data:image/png;base64,${Buffer.alloc(MAX_ATTACHMENT_SIZE + 1).toString("base64")}`;
    expect(attachmentSchema.safeParse({ dataUrl: dataAtLimit, mimeType: "image/png" }).success).toBe(true);
    expect(attachmentSchema.safeParse({ dataUrl: dataOverLimit, mimeType: "image/png" }).success).toBe(false);
  });

  it("validates message bodies, required fields, and property types", () => {
    expect(createMessageSchema.safeParse({ senderId: "user-1" }).success).toBe(true);
    expect(createMessageSchema.safeParse({ senderId: "user-1", content: "", attachments: [] }).success).toBe(true);
    expect(createMessageSchema.safeParse({ content: "Hello" }).success).toBe(false);
    expect(createMessageSchema.safeParse({ senderId: 1 }).success).toBe(false);
    expect(createMessageSchema.safeParse({ senderId: "user-1", content: 3 }).success).toBe(false);
    expect(createMessageSchema.safeParse({ senderId: "user-1", senderName: "Other" }).success).toBe(false);
  });

  it("validates message route parameters and after query values", () => {
    expect(messageIdParamsSchema.safeParse({ messageId: uuid }).success).toBe(true);
    expect(messageIdParamsSchema.safeParse({ messageId: "bad-id" }).success).toBe(false);
    expect(conversationMessagesParamsSchema.safeParse({ conversationId: uuid }).success).toBe(true);
    expect(conversationMessagesParamsSchema.safeParse({}).success).toBe(false);
    expect(conversationMessagesQuerySchema.safeParse({}).success).toBe(true);
    expect(conversationMessagesQuerySchema.safeParse({ after: "2026-01-01T00:00:00.000Z" }).success).toBe(true);
    expect(conversationMessagesQuerySchema.safeParse({ after: "not-a-date" }).success).toBe(false);
    expect(conversationMessagesQuerySchema.safeParse({ after: 12 }).success).toBe(false);
  });
});

describe("conversation schemas", () => {
  it("validates conversation creation data", () => {
    expect(createConversationSchema.safeParse({ createdBy: "user-1" }).success).toBe(true);
    expect(createConversationSchema.safeParse({ createdBy: "user-1", isGroup: true, name: null }).success).toBe(true);
    expect(createConversationSchema.safeParse({}).success).toBe(false);
    expect(createConversationSchema.safeParse({ createdBy: "user-1", isGroup: "true" }).success).toBe(false);
    expect(createConversationSchema.safeParse({ createdBy: "user-1", id: uuid }).success).toBe(false);
  });

  it("validates conversation IDs and user conversation parameters", () => {
    expect(conversationIdParamsSchema.safeParse({ conversationId: uuid }).success).toBe(true);
    expect(conversationIdParamsSchema.safeParse({ conversationId: "invalid" }).success).toBe(false);
    expect(userConversationsParamsSchema.safeParse({ userId: "clerk-user" }).success).toBe(true);
    expect(userConversationsParamsSchema.safeParse({}).success).toBe(false);
    expect(userConversationsParamsSchema.safeParse({ userId: 5 }).success).toBe(false);
  });
});

describe("conversation member schemas", () => {
  it("validates member creation and settings", () => {
    expect(addConversationMemberSchema.safeParse({ userId: "user-1" }).success).toBe(true);
    expect(addConversationMemberSchema.safeParse({}).success).toBe(false);
    expect(addConversationMemberSchema.safeParse({ userId: 1 }).success).toBe(false);
    expect(updateConversationMemberSettingsSchema.safeParse({ notificationsEnabled: false }).success).toBe(true);
    expect(updateConversationMemberSettingsSchema.safeParse({}).success).toBe(false);
    expect(updateConversationMemberSettingsSchema.safeParse({ notificationsEnabled: "false" }).success).toBe(false);
  });

  it("validates the combined conversation and member path", () => {
    const valid = { conversationId: uuid, userId: "user-1" };
    expect(conversationMemberParamsSchema.safeParse(valid).success).toBe(true);
    expect(conversationMemberParamsSchema.safeParse({ ...valid, conversationId: "bad-id" }).success).toBe(false);
    expect(conversationMemberParamsSchema.safeParse({ conversationId: uuid }).success).toBe(false);
  });
});

describe("user schemas", () => {
  const validUser = { id: "user-1", email: "person@example.com", name: "Person" };

  it("validates create and upsert user data without protected fields", () => {
    for (const schema of [createUserSchema, upsertUserSchema]) {
      expect(schema.safeParse(validUser).success).toBe(true);
      expect(schema.safeParse({ id: "user-1", name: "Person" }).success).toBe(false);
      expect(schema.safeParse({ ...validUser, email: 3 }).success).toBe(false);
      expect(schema.safeParse({ ...validUser, isDeleted: true }).success).toBe(false);
    }
  });

  it("validates editable user fields and user route parameters", () => {
    expect(updateUserSchema.safeParse({ name: "Updated" }).success).toBe(true);
    expect(updateUserSchema.safeParse({ activeStatusEnabled: false }).success).toBe(true);
    expect(updateUserSchema.safeParse({ activeStatusEnabled: "false" }).success).toBe(false);
    expect(updateUserSchema.safeParse({ id: "other-user" }).success).toBe(false);
    expect(userIdParamsSchema.safeParse({ id: "clerk-user" }).success).toBe(true);
    expect(userIdParamsSchema.safeParse({}).success).toBe(false);
    expect(userIdParamsSchema.safeParse({ id: 2 }).success).toBe(false);
  });
});

describe("typing schemas", () => {
  it("validates typing status and optional client identity", () => {
    expect(setTypingSchema.safeParse({ isTyping: true }).success).toBe(true);
    expect(setTypingSchema.safeParse({ isTyping: false, userId: "user-1" }).success).toBe(true);
    expect(setTypingSchema.safeParse({}).success).toBe(false);
    expect(setTypingSchema.safeParse({ isTyping: "true" }).success).toBe(false);
    expect(setTypingSchema.safeParse({ isTyping: true, userId: 1 }).success).toBe(false);
  });

  it("validates conversation route identifiers", () => {
    expect(typingParamsSchema.safeParse({ conversationId: uuid }).success).toBe(true);
    expect(typingParamsSchema.safeParse({ conversationId: "invalid" }).success).toBe(false);
    expect(typingParamsSchema.safeParse({}).success).toBe(false);
  });
});

describe("environment schema", () => {
  it("accepts optional configuration and valid URL/port values", () => {
    expect(envSchema.safeParse({}).success).toBe(true);
    expect(envSchema.safeParse({ PORT: "0", DATABASE_URL: "postgres://user:pass@localhost/db", FRONTEND_URL: "http://localhost:5173" }).success).toBe(true);
    expect(envSchema.safeParse({ PORT: "65535" }).success).toBe(true);
  });

  it("rejects malformed configuration values", () => {
    expect(envSchema.safeParse({ PORT: "not-a-port" }).success).toBe(false);
    expect(envSchema.safeParse({ PORT: "65536" }).success).toBe(false);
    expect(envSchema.safeParse({ DATABASE_URL: "not-a-url" }).success).toBe(false);
    expect(envSchema.safeParse({ FRONTEND_URL: "not-a-url" }).success).toBe(false);
    expect(envSchema.safeParse({ PORT: 3000 }).success).toBe(false);
  });
});
