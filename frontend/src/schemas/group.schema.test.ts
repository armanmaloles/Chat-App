import { describe, expect, it } from "vitest";
import { groupCreationSchema } from "./group.schema";

describe("group creation schema", () => {
  it("accepts an optional name and one or more member IDs", () => {
    expect(groupCreationSchema.safeParse({ name: "", memberIds: ["user-1"] }).success).toBe(true);
    expect(groupCreationSchema.safeParse({ name: "Team", memberIds: ["user-1", "user-2"] }).success).toBe(true);
  });

  it("rejects missing fields, invalid types, and an empty selection", () => {
    expect(groupCreationSchema.safeParse({ name: "" }).success).toBe(false);
    expect(groupCreationSchema.safeParse({ name: "", memberIds: [] }).success).toBe(false);
    expect(groupCreationSchema.safeParse({ name: 7, memberIds: ["user-1"] }).success).toBe(false);
    expect(groupCreationSchema.safeParse({ name: "", memberIds: [1] }).success).toBe(false);
  });
});
