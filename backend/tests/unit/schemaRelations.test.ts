import { describe, expect, it } from "vitest";
import { createTableRelationsHelpers } from "drizzle-orm";
import {
  users,
  usersRelations,
  conversationsRelations,
  conversationMembersRelations,
  messagesRelations,
  conversations,
  conversationMembers,
  messages,
} from "../../src/db/schema";

describe("Drizzle schema relations", () => {
  it("defines every exported relation configuration", () => {
    expect(usersRelations.config).toBeTypeOf("function");
    expect(conversationsRelations.config).toBeTypeOf("function");
    expect(conversationMembersRelations.config).toBeTypeOf("function");
    expect(messagesRelations.config).toBeTypeOf("function");

    expect(usersRelations.config).toBeDefined();
    expect(conversationsRelations.config).toBeDefined();
    expect(conversationMembersRelations.config).toBeDefined();
    expect(messagesRelations.config).toBeDefined();
  });

  it("executes relation configuration callbacks", () => {
    expect(
      usersRelations.config(createTableRelationsHelpers(users)),
    ).toBeDefined();
    expect(
      conversationsRelations.config(
        createTableRelationsHelpers(conversations),
      ),
    ).toBeDefined();
    expect(
      conversationMembersRelations.config(
        createTableRelationsHelpers(conversationMembers),
      ),
    ).toBeDefined();
    expect(
      messagesRelations.config(createTableRelationsHelpers(messages)),
    ).toBeDefined();
  });

  it("executes inline foreign-key and table configuration metadata", () => {
    const inlineForeignKeysSymbol = Object.getOwnPropertySymbols(conversations)
      .find((symbol) => String(symbol) === "Symbol(drizzle:PgInlineForeignKeys)");
    expect(inlineForeignKeysSymbol).toBeDefined();

    const allTables = [conversations, conversationMembers, messages];
    for (const table of allTables) {
      const foreignKeysSymbol = Object.getOwnPropertySymbols(table)
        .find((symbol) => String(symbol) === "Symbol(drizzle:PgInlineForeignKeys)");
      if (foreignKeysSymbol) {
        const foreignKeys = (table as unknown as Record<symbol, unknown[]>)[
          foreignKeysSymbol
        ];
        for (const foreignKey of foreignKeys) {
          const reference = (
            foreignKey as { reference?: () => unknown }
          ).reference;
          if (typeof reference === "function") {
            reference();
          }
          expect(foreignKey).toBeDefined();
        }
      }
    }
  });
});
