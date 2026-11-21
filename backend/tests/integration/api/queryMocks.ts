import { vi } from "vitest";

export const queryMocks = {
  addMemberToConversation: vi.fn(),
  createConversation: vi.fn(),
  createUser: vi.fn(),
  deleteMessage: vi.fn(),
  deleteUser: vi.fn(),
  getAllUsers: vi.fn(),
  getConversationById: vi.fn(),
  getConversationMembers: vi.fn(),
  getConversationMessages: vi.fn(),
  getMessageById: vi.fn(),
  getUserById: vi.fn(),
  getUserConversations: vi.fn(),
  removeMemberFromConversation: vi.fn(),
  sendMessage: vi.fn(),
  updateConversationMemberSettings: vi.fn(),
  updateUser: vi.fn(),
  upsertUser: vi.fn(),
};
