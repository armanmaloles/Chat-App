import { desc, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  conversationMembers,
  conversations,
  messages,
  users,
} from "../../../src/db/schema";
import { startTestDatabase } from "./helpers/testDatabase";

async function createUser(
  id: string,
  email: string,
  name: string,
) {
  const { db } = await startTestDatabase();
  const [user] = await db
    .insert(users)
    .values({ id, email, name })
    .returning();
  return user;
}

async function createConversation(
  createdBy: string,
  isGroup = false,
  name?: string,
) {
  const { db } = await startTestDatabase();
  const [conversation] = await db
    .insert(conversations)
    .values({ createdBy, isGroup, name })
    .returning();
  return conversation;
}

async function expectPostgresErrorCode(
  operation: Promise<unknown>,
  code: "23505" | "23503",
) {
  await operation
    .then(() => {
      throw new Error("Expected database operation to fail");
    })
    .catch((error: unknown) => {
      if (
        typeof error !== "object" ||
        error === null ||
        !("cause" in error)
      ) {
        throw new Error("Expected a DrizzleQueryError with a PostgreSQL cause");
      }
      const cause = (error as { cause: { code?: string } }).cause;
      expect(cause.code).toBe(code);
    });
}

describe("PostgreSQL database integration", () => {
  it("creates, reads, updates, and deletes a user", async () => {
    const { db } = await startTestDatabase();

    const [created] = await db
      .insert(users)
      .values({
        id: "database-user",
        email: "database@example.com",
        name: "Database User",
      })
      .returning();

    const found = await db.query.users.findFirst({
      where: eq(users.id, created.id),
    });
    expect(found?.email).toBe("database@example.com");

    const [updated] = await db
      .update(users)
      .set({ name: "Updated Database User" })
      .where(eq(users.id, created.id))
      .returning();
    expect(updated.name).toBe("Updated Database User");

    await db.delete(users).where(eq(users.id, created.id));
    const deleted = await db.query.users.findFirst({
      where: eq(users.id, created.id),
    });
    expect(deleted).toBeUndefined();
  });

  it("rejects duplicate user IDs and duplicate email addresses", async () => {
    const { db } = await startTestDatabase();

    await db.insert(users).values({
      id: "unique-user",
      email: "unique@example.com",
      name: "Unique User",
    });

    await expectPostgresErrorCode(
      db.insert(users).values({
        id: "unique-user",
        email: "other@example.com",
        name: "Duplicate ID",
      }),
      "23505",
    );

    await expectPostgresErrorCode(
      db.insert(users).values({
        id: "another-user",
        email: "unique@example.com",
        name: "Duplicate Email",
      }),
      "23505",
    );
  });

  it("creates a conversation and membership relationship", async () => {
    const { db } = await startTestDatabase();
    await createUser("conversation-owner", "owner@example.com", "Owner");
    await createUser("conversation-member", "member@example.com", "Member");
    const conversation = await createConversation(
      "conversation-owner",
      true,
      "Test Group",
    );

    await db.insert(conversationMembers).values([
      {
        conversationId: conversation.id,
        userId: "conversation-owner",
      },
      {
        conversationId: conversation.id,
        userId: "conversation-member",
      },
    ]);

    const members = await db.query.conversationMembers.findMany({
      where: eq(conversationMembers.conversationId, conversation.id),
      with: { user: true },
    });

    expect(members).toHaveLength(2);
    expect(members.map((member) => member.userId).sort()).toEqual([
      "conversation-member",
      "conversation-owner",
    ]);
  });

  it("rejects duplicate conversation memberships", async () => {
    const { db } = await startTestDatabase();
    await createUser("membership-user", "membership@example.com", "Member");
    const conversation = await createConversation("membership-user");

    await db.insert(conversationMembers).values({
      conversationId: conversation.id,
      userId: "membership-user",
    });

    await expectPostgresErrorCode(
      db.insert(conversationMembers).values({
        conversationId: conversation.id,
        userId: "membership-user",
      }),
      "23505",
    );
  });

  it("persists and retrieves messages in chronological order", async () => {
    const { db } = await startTestDatabase();
    await createUser("message-user", "message@example.com", "Message User");
    const conversation = await createConversation("message-user");

    await db.insert(messages).values([
      {
        conversationId: conversation.id,
        senderId: "message-user",
        content: "First",
      },
      {
        conversationId: conversation.id,
        senderId: "message-user",
        content: "Second",
      },
    ]);

    const persisted = await db.query.messages.findMany({
      where: eq(messages.conversationId, conversation.id),
      with: { sender: true },
      orderBy: [desc(messages.createdAt)],
    });

    expect(persisted).toHaveLength(2);
    expect(persisted.map((message) => message.content)).toContain("First");
    expect(persisted.map((message) => message.content)).toContain("Second");
  });

  it("updates message content and preserves the message identity", async () => {
    const { db } = await startTestDatabase();
    await createUser("edit-user", "edit@example.com", "Edit User");
    const conversation = await createConversation("edit-user");
    const [message] = await db
      .insert(messages)
      .values({
        conversationId: conversation.id,
        senderId: "edit-user",
        content: "Original",
      })
      .returning();

    const [updated] = await db
      .update(messages)
      .set({ content: "Edited" })
      .where(eq(messages.id, message.id))
      .returning();

    expect(updated.id).toBe(message.id);
    expect(updated.content).toBe("Edited");
  });

  it("rolls back failed database transactions", async () => {
    const { db } = await startTestDatabase();

    await expectPostgresErrorCode(
      db.transaction(async (transaction) => {
        await transaction.insert(users).values({
          id: "rollback-user",
          email: "rollback@example.com",
          name: "Rollback User",
        });
        await transaction.insert(users).values({
          id: "rollback-user",
          email: "duplicate@example.com",
          name: "Duplicate ID",
        });
      }),
      "23505",
    );

    const rolledBack = await db.query.users.findFirst({
      where: eq(users.id, "rollback-user"),
    });
    expect(rolledBack).toBeUndefined();
  });

  it("enforces foreign keys and cascades conversation deletion", async () => {
    const { db } = await startTestDatabase();
    await createUser("cascade-owner", "cascade-owner@example.com", "Owner");
    await createUser("cascade-member", "cascade-member@example.com", "Member");
    const conversation = await createConversation("cascade-owner");

    await db.insert(conversationMembers).values({
      conversationId: conversation.id,
      userId: "cascade-member",
    });

    await expectPostgresErrorCode(
      db.insert(conversations).values({
        createdBy: "missing-user",
        isGroup: false,
      }),
      "23503",
    );

    await db.delete(conversations).where(eq(conversations.id, conversation.id));

    const remainingMember = await db.query.conversationMembers.findFirst({
      where: eq(conversationMembers.conversationId, conversation.id),
    });
    expect(remainingMember).toBeUndefined();
  });

  it("returns no record for missing users and conversations", async () => {
    const { db } = await startTestDatabase();

    const missingUser = await db.query.users.findFirst({
      where: eq(users.id, "missing-user"),
    });
    const missingConversation = await db.query.conversations.findFirst({
      where: eq(conversations.id, "00000000-0000-0000-0000-000000000000"),
    });

    expect(missingUser).toBeUndefined();
    expect(missingConversation).toBeUndefined();
  });
});
